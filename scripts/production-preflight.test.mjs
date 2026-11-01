import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readFileSync,
  mkdtempSync,
  writeFileSync,
  chmodSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  backupMetadata,
  blockers,
  inspectPostgres,
  inspectCheckout,
  manifest,
  migrationState,
  parseManifest,
  sanitize,
} from './production-preflight.mjs';

const expected = { '20261021070000_contact_crm_intake': 'a'.repeat(64) };
const secret = 'PRIVATE_CUSTOMER_SECRET_CANARY';
const empty = () => ({
  version: 1,
  kind: 'grihabandhu-postgres',
  deploymentReady: false,
  checkout: { sha: 'b'.repeat(40), clean: true, onMain: true },
  databaseHostHash: 'c'.repeat(64),
  database: null,
  backup: { available: false },
});

test('checkout status disables optional index writes on the production checkout', () => {
  const calls = [];
  const checkout = inspectCheckout((executable, args) => {
    assert.equal(executable, 'git');
    calls.push(args);
    if (args.includes('status')) {
      assert.deepEqual(args, ['--no-optional-locks', 'status', '--porcelain']);
      return '';
    }
    return args[0] === 'rev-parse' ? 'a'.repeat(40) : 'main';
  });
  assert.equal(calls.length, 3);
  assert.deepEqual(checkout, {
    sha: 'a'.repeat(40),
    clean: true,
    onMain: true,
  });
  const unavailable = inspectCheckout((executable, args) =>
    args.includes('status')
      ? null
      : args[0] === 'rev-parse'
        ? 'a'.repeat(40)
        : 'main',
  );
  assert.equal(unavailable.clean, false);
});

test('manifest includes reviewed SQL bytes and rejects malformed input', () => {
  const actual = manifest();
  assert.ok(actual['20261021070000_contact_crm_intake']);
  assert.ok(actual['20261021071000_demo_verification_recovery']);
  assert.deepEqual(
    parseManifest(Buffer.from(JSON.stringify(actual)).toString('base64')),
    actual,
  );
  assert.throws(() =>
    parseManifest(Buffer.from(JSON.stringify({ secret })).toString('base64')),
  );
});

test('history separates pending, failed, checksum mismatch, rolled back and unknown migrations', () => {
  const result = migrationState(expected, [
    {
      migration_name: Object.keys(expected)[0],
      checksum: 'wrong',
      finished: false,
      rolled_back: false,
    },
    {
      migration_name: 'not_in_reviewed_source',
      finished: true,
      rolled_back: false,
    },
    { migration_name: 'rolled_back', finished: false, rolled_back: true },
  ]);
  assert.equal(result.pending.length, 1);
  assert.equal(result.failed.length, 1);
  assert.equal(result.checksumMismatch.length, 1);
  assert.equal(result.unknownAppliedCount, 1);
  assert.ok(!JSON.stringify(result).includes('not_in_reviewed_source'));
});

test('database inspection starts read only, reads catalogs/history only, then rolls back and closes', async () => {
  const calls = [];
  const client = {
    async connect() {
      calls.push('connect');
    },
    async end() {
      calls.push('end');
    },
    async query(sql) {
      calls.push(sql);
      assert.doesNotMatch(
        sql,
        /\b(?:INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|GRANT)\b/i,
      );
      if (sql.includes('current_database'))
        return { rows: [{ database: secret, role: secret, read_only: 'on' }] };
      if (sql.includes('to_regclass')) return { rows: [{ present: true }] };
      if (sql.includes('FROM public._prisma_migrations'))
        return {
          rows: [
            {
              migration_name: Object.keys(expected)[0],
              checksum: 'a'.repeat(64),
              finished: true,
              rolled_back: false,
            },
          ],
        };
      return { rows: [] };
    },
  };
  const result = await inspectPostgres(client, expected);
  assert.equal(calls[1], 'BEGIN READ ONLY');
  assert.deepEqual(calls.slice(-2), ['ROLLBACK', 'end']);
  assert.ok(!JSON.stringify(result).includes(secret));
  assert.equal(result.pending.length, 0);
});

test('read-only denial and query failure close the connection without returning raw errors', async () => {
  let closed = false;
  const client = {
    async connect() {},
    async end() {
      closed = true;
    },
    async query(sql) {
      if (sql === 'BEGIN READ ONLY' || sql === 'ROLLBACK') return {};
      return { rows: [{ read_only: 'off' }] };
    },
  };
  await assert.rejects(inspectPostgres(client, expected), /read_only_required/);
  assert.equal(closed, true);
});

test('connection failure still closes the client; catalog failure rolls back', async () => {
  for (const connectFailure of [true, false]) {
    const calls = [];
    const client = {
      async connect() {
        if (connectFailure) throw new Error(secret);
      },
      async end() {
        calls.push('end');
      },
      async query(sql) {
        calls.push(sql);
        if (sql !== 'BEGIN READ ONLY' && sql !== 'ROLLBACK')
          throw new Error(secret);
        return {};
      },
    };
    await assert.rejects(inspectPostgres(client, expected));
    assert.equal(calls.at(-1), 'end');
    if (!connectFailure) assert.equal(calls.at(-2), 'ROLLBACK');
  }
});

test('RDS lookup is derived, instance-scoped and fails closed on unavailable or mismatched metadata', () => {
  let called = false;
  assert.equal(
    backupMetadata('postgresql://u:p@localhost/db', () => {
      called = true;
    }).available,
    false,
  );
  assert.equal(called, false);
  const result = backupMetadata(
    'postgresql://u:p@application.abc123.ap-south-1.rds.amazonaws.com/db',
    (executable, args) => {
      assert.equal(executable, 'aws');
      if (args[0] === '--version') return 'aws-cli/2.fixture';
      assert.deepEqual(args.slice(0, 4), [
        'rds',
        'describe-db-instances',
        '--db-instance-identifier',
        'application',
      ]);
      assert.ok(!args.some((arg) => /create|restore|modify/.test(arg)));
      return JSON.stringify({
        DBInstances: [
          {
            Endpoint: { Address: 'different.example.com' },
            DBInstanceStatus: 'available',
            BackupRetentionPeriod: 7,
            LatestRestorableTime: '2026-10-21T00:00:00Z',
            Password: secret,
          },
        ],
      });
    },
  );
  assert.equal(result.available, false);
  assert.ok(!JSON.stringify(result).includes(secret));
  const success = backupMetadata(
    'postgresql://u:p@application.abc123.ap-south-1.rds.amazonaws.com/db',
    (executable, args) =>
      args[0] === '--version'
        ? 'aws-cli/2.fixture'
        : JSON.stringify({
            DBInstances: [
              {
                Endpoint: {
                  Address: 'application.abc123.ap-south-1.rds.amazonaws.com',
                },
                DBInstanceStatus: 'available',
                BackupRetentionPeriod: 7,
                LatestRestorableTime: '2026-10-21T00:00:00Z',
              },
            ],
          }),
  );
  assert.equal(success.available, true);
  assert.equal(success.restoreVerified, false);
});

test('backup evidence explains unavailability without claiming backups are absent or printing errors', () => {
  const target =
    'postgresql://u:p@application.abc123.ap-south-1.rds.amazonaws.com/db';
  assert.equal(
    backupMetadata('postgresql://u:p@localhost/db').reason,
    'endpoint_not_standard_rds_instance',
  );
  assert.equal(
    backupMetadata(target, () => null).reason,
    'aws_cli_unavailable',
  );
  assert.equal(
    backupMetadata(target, (executable, args) =>
      args[0] === '--version' ? 'aws-cli/2.fixture' : null,
    ).reason,
    'aws_metadata_request_failed',
  );
  const invalid = backupMetadata(target, (executable, args) =>
    args[0] === '--version' ? 'aws-cli/2.fixture' : secret,
  );
  assert.equal(invalid.reason, 'metadata_invalid');
  assert.ok(!JSON.stringify(invalid).includes(secret));
});

test('sanitization strips unknown fields and cannot claim deployment readiness or verified restore', () => {
  const result = sanitize(
    {
      ...empty(),
      secret,
      backup: { available: true, restoreVerified: true, secret },
    },
    expected,
  );
  assert.equal(result.deploymentReady, false);
  assert.equal(result.backup.restoreVerified, false);
  assert.ok(result.blockers.includes('database_unavailable'));
  assert.ok(result.blockers.includes('runtime_database_match_unverified'));
  assert.ok(!JSON.stringify(result).includes(secret));
  assert.throws(() =>
    sanitize({ ...empty(), deploymentReady: true }, expected),
  );
  assert.ok(blockers(empty()).length);
});

test('SSH wrapper never logs untrusted stdout/stderr and executes only the fixed read-only command', () => {
  const directory = mkdtempSync(join(tmpdir(), 'preflight-test-'));
  try {
    const bin = join(directory, 'bin');
    // A single mock tool handles three commands without any remote access.
    for (const name of ['ssh', 'ssh-keyscan', 'ssh-keygen']) {
      const path = join(directory, name);
      writeFileSync(
        path,
        name === 'ssh'
          ? '#!/bin/sh\nprintf "%s" "$*" > "$PREFLIGHT_CAPTURE"\ncat "$PREFLIGHT_FIXTURE"\nprintf "%s" "' +
              secret +
              '" >&2\n'
          : '#!/bin/sh\nprintf "%s\\n" "256 SHA256:fixture fixture"\n',
      );
      chmodSync(path, 0o700);
    }
    const fixture = join(directory, 'fixture.json');
    writeFileSync(fixture, JSON.stringify({ ...empty(), token: secret }));
    const result = spawnSync('bash', ['scripts/production-preflight.sh'], {
      encoding: 'utf8',
      env: {
        PATH: directory + ':' + process.env.PATH,
        EC2_HOST: 'fixture.invalid',
        EC2_USER: 'ubuntu',
        PREFLIGHT_FIXTURE: fixture,
        PREFLIGHT_CAPTURE: bin,
      },
    });
    assert.equal(result.status, 2);
    assert.ok(!result.stdout.includes(secret));
    assert.ok(!result.stderr.includes(secret));
    assert.match(result.stdout, /deploymentReady/);
    const command = readFileSync(bin, 'utf8');
    assert.match(command, /cd \/home\/ubuntu\/GrihaBandhu-backend/);
    assert.doesNotMatch(command, /git pull|install|restart|migrate|seed/);
    writeFileSync(fixture, secret);
    const invalid = spawnSync('bash', ['scripts/production-preflight.sh'], {
      encoding: 'utf8',
      env: {
        PATH: directory + ':' + process.env.PATH,
        EC2_HOST: 'fixture.invalid',
        EC2_USER: 'ubuntu',
        PREFLIGHT_FIXTURE: fixture,
        PREFLIGHT_CAPTURE: bin,
      },
    });
    assert.equal(invalid.status, 2);
    assert.ok(!invalid.stdout.includes(secret));
    assert.match(invalid.stdout, /preflight_unavailable/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('workflow is repository/main/manual-only, read-scoped, credential-safe and contains no deployment step', () => {
  const workflow = readFileSync(
    '.github/workflows/production-preflight.yml',
    'utf8',
  );
  assert.match(workflow, /on:\n  workflow_dispatch:\n/);
  assert.match(
    workflow,
    /github\.repository == 'DiarchGroup\/GrihaBandhu-backend'/,
  );
  assert.match(
    workflow,
    /github\.event_name == 'workflow_dispatch'.*github\.ref == 'refs\/heads\/main'/,
  );
  assert.match(workflow, /contents: read/);
  assert.match(workflow, /persist-credentials: false/);
  assert.doesNotMatch(
    workflow,
    /pull_request|workflow_run|\bpush:|write|pnpm |npm |restart|migrate deploy/,
  );
});
