import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const sha = (value) => (/^[a-f0-9]{40}$/.test(value || '') ? value : null);
const digest = (value) => (/^[a-f0-9]{64}$/.test(value || '') ? value : null);
const migrationName = (value) => /^\d{14}_[a-z0-9_]+$/.test(value || '');
const backupReasons = [
  'not_checked',
  'endpoint_not_standard_rds_instance',
  'aws_cli_unavailable',
  'aws_metadata_request_failed',
  'metadata_invalid',
  'instance_mismatch',
  'instance_not_available',
  'retention_disabled',
  'restore_point_unavailable',
  'metadata_available',
];
const codes = [
  'checkout_unverified',
  'checkout_dirty',
  'checkout_not_main',
  'database_unavailable',
  'history_missing',
  'migration_failed',
  'migration_checksum_mismatch',
  'unknown_applied_migration',
  'migrations_pending',
  'schema_missing',
  'backup_metadata_unavailable',
  'backup_restore_unverified',
  'runtime_database_match_unverified',
  'target_approval_required',
];
const schemaColumns = [
  'contact_messages.source',
  'contact_messages.intent',
  'contact_messages.timeframe',
  'contact_messages.consent_to_contact',
  'contact_messages.idempotency_key',
  'contact_messages.capture_hash',
  'contact_messages.updated_at',
  'contact_crm_outbox.lease_token',
  'contact_events.after_json',
  'otp_verifications.verified_at',
  'otp_verifications.project_id',
];

export function command(executable, args) {
  try {
    return execFileSync(executable, args, {
      encoding: 'utf8',
      timeout: 10000,
      maxBuffer: 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return null;
  }
}

export function manifest(root = process.cwd()) {
  const directory = resolve(root, 'prisma/migrations');
  return Object.fromEntries(
    readdirSync(directory)
      .filter(migrationName)
      .sort()
      .map((name) => [
        name,
        hash(readFileSync(resolve(directory, name, 'migration.sql'))),
      ]),
  );
}

export function parseManifest(encoded) {
  const value = JSON.parse(
    Buffer.from(encoded || '', 'base64').toString('utf8'),
  );
  if (
    !value ||
    Array.isArray(value) ||
    typeof value !== 'object' ||
    !Object.keys(value).length ||
    Object.keys(value).length > 500 ||
    Object.entries(value).some(
      ([name, checksum]) => !migrationName(name) || !digest(checksum),
    )
  )
    throw new Error('invalid_manifest');
  return value;
}

export function migrationState(expected, rows) {
  const active = rows.filter((row) => row.rolled_back !== true);
  return {
    pending: Object.keys(expected).filter(
      (name) =>
        !active.some(
          (row) => row.migration_name === name && row.finished === true,
        ),
    ),
    failed: Object.keys(expected).filter((name) =>
      active.some(
        (row) => row.migration_name === name && row.finished !== true,
      ),
    ),
    checksumMismatch: Object.keys(expected).filter((name) =>
      active.some(
        (row) => row.migration_name === name && row.checksum !== expected[name],
      ),
    ),
    unknownAppliedCount: active.filter(
      (row) => !(row.migration_name in expected),
    ).length,
  };
}

export async function inspectPostgres(client, expected) {
  let connected = false;
  try {
    await client.connect();
    connected = true;
    // First SQL statement. No application modules, DDL or customer-table reads.
    await client.query('BEGIN READ ONLY');
    const identity = (
      await client.query(
        "SELECT current_database() AS database, current_user AS role, current_setting('transaction_read_only') AS read_only",
      )
    ).rows[0];
    if (identity?.read_only !== 'on') throw new Error('read_only_required');
    const history =
      (
        await client.query(
          "SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS present",
        )
      ).rows[0]?.present === true;
    const rows = history
      ? (
          await client.query(
            'SELECT migration_name, checksum, finished_at IS NOT NULL AS finished, rolled_back_at IS NOT NULL AS rolled_back FROM public._prisma_migrations ORDER BY started_at LIMIT 5001',
          )
        ).rows
      : [];
    if (rows.length > 5000) throw new Error('history_too_large');
    const columns = (
      await client.query(
        "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1::text[])",
        [
          [
            'contact_messages',
            'contact_crm_outbox',
            'contact_events',
            'otp_verifications',
          ],
        ],
      )
    ).rows;
    return {
      reachable: true,
      readOnly: true,
      identityHash: hash(identity.database + '\0' + identity.role),
      historyPresent: history,
      ...migrationState(expected, rows),
      columnsPresent: Object.fromEntries(
        schemaColumns.map((name) => [
          name,
          columns.some(
            (column) => column.table_name + '.' + column.column_name === name,
          ),
        ]),
      ),
    };
  } finally {
    try {
      if (connected) await client.query('ROLLBACK');
    } finally {
      await client.end();
    }
  }
}

export function backupMetadata(connectionString, run = command) {
  // Only a standard instance endpoint is derivable without guessing a target.
  // No account-wide listing, backup creation, restore or IAM changes.
  const unavailable = (reason) => ({
    available: false,
    reason,
    retentionDays: null,
    latestRestorableTime: null,
    restoreVerified: false,
  });
  try {
    const hostname = new URL(connectionString).hostname;
    const match =
      /^([a-z][a-z0-9-]*)\.[a-z0-9]+\.([a-z]{2}(?:-[a-z]+)+-\d)\.rds\.amazonaws\.com$/.exec(
        hostname,
      );
    if (!match) return unavailable('endpoint_not_standard_rds_instance');
    const version = run('aws', ['--version']);
    if (typeof version !== 'string') return unavailable('aws_cli_unavailable');
    const raw = run('aws', [
      'rds',
      'describe-db-instances',
      '--db-instance-identifier',
      match[1],
      '--region',
      match[2],
      '--output',
      'json',
      '--no-cli-pager',
    ]);
    if (raw === null) return unavailable('aws_metadata_request_failed');
    const instances = JSON.parse(raw || '{}').DBInstances;
    const instance =
      Array.isArray(instances) && instances.length === 1 ? instances[0] : null;
    if (!instance) return unavailable('metadata_invalid');
    if (instance.Endpoint?.Address !== hostname)
      return unavailable('instance_mismatch');
    if (instance.DBInstanceStatus !== 'available')
      return unavailable('instance_not_available');
    const retentionDays =
      Number.isInteger(instance?.BackupRetentionPeriod) &&
      instance.BackupRetentionPeriod > 0
        ? instance.BackupRetentionPeriod
        : null;
    const time = Date.parse(instance?.LatestRestorableTime);
    const latestRestorableTime = Number.isFinite(time)
      ? new Date(time).toISOString()
      : null;
    if (retentionDays === null) return unavailable('retention_disabled');
    if (latestRestorableTime === null)
      return unavailable('restore_point_unavailable');
    const available =
      instance?.Endpoint?.Address === hostname &&
      instance?.DBInstanceStatus === 'available' &&
      retentionDays !== null &&
      latestRestorableTime !== null;
    return {
      available,
      reason: 'metadata_available',
      retentionDays: available ? retentionDays : null,
      latestRestorableTime: available ? latestRestorableTime : null,
      restoreVerified: false,
    };
  } catch {
    return unavailable('metadata_invalid');
  }
}

export function blockers(report) {
  const result = [
    'backup_restore_unverified',
    'runtime_database_match_unverified',
    'target_approval_required',
  ];
  if (!report.checkout.sha) result.push('checkout_unverified');
  if (report.checkout.clean !== true) result.push('checkout_dirty');
  if (report.checkout.onMain !== true) result.push('checkout_not_main');
  if (
    !report.database?.reachable ||
    !report.database.readOnly ||
    !report.database.identityHash
  )
    result.push('database_unavailable');
  else {
    if (!report.database.historyPresent) result.push('history_missing');
    if (report.database.failed.length) result.push('migration_failed');
    if (report.database.checksumMismatch.length)
      result.push('migration_checksum_mismatch');
    if (report.database.unknownAppliedCount)
      result.push('unknown_applied_migration');
    if (report.database.pending.length) result.push('migrations_pending');
    if (Object.values(report.database.columnsPresent).some((value) => !value))
      result.push('schema_missing');
  }
  if (!report.backup.available) result.push('backup_metadata_unavailable');
  return result;
}

export function sanitize(value, expected) {
  // Runner-side second boundary: never echo remote stdout, stderr or errors.
  if (
    value?.version !== 1 ||
    value.kind !== 'grihabandhu-postgres' ||
    value.deploymentReady !== false
  )
    throw new Error('invalid_report');
  const names = (values) => {
    if (
      !Array.isArray(values) ||
      values.length > 500 ||
      values.some((name) => !Object.hasOwn(expected, name))
    )
      throw new Error('invalid_report');
    return values;
  };
  const bool = (value) => value === true;
  const db = value.database;
  const database =
    db === null
      ? null
      : {
          reachable: bool(db?.reachable),
          readOnly: bool(db?.readOnly),
          identityHash: digest(db?.identityHash),
          historyPresent: bool(db?.historyPresent),
          pending: names(db?.pending),
          failed: names(db?.failed),
          checksumMismatch: names(db?.checksumMismatch),
          unknownAppliedCount:
            Number.isSafeInteger(db?.unknownAppliedCount) &&
            db.unknownAppliedCount >= 0
              ? db.unknownAppliedCount
              : 0,
          columnsPresent: Object.fromEntries(
            schemaColumns.map((key) => [key, bool(db?.columnsPresent?.[key])]),
          ),
        };
  const time = Date.parse(value.backup?.latestRestorableTime);
  const safe = {
    version: 1,
    kind: 'grihabandhu-postgres',
    deploymentReady: false,
    checkout: {
      sha: sha(value.checkout?.sha),
      clean: bool(value.checkout?.clean),
      onMain: bool(value.checkout?.onMain),
    },
    databaseHostHash: digest(value.databaseHostHash),
    database,
    backup: {
      available: bool(value.backup?.available),
      reason: backupReasons.includes(value.backup?.reason)
        ? value.backup.reason
        : 'not_checked',
      retentionDays:
        Number.isInteger(value.backup?.retentionDays) &&
        value.backup.retentionDays > 0
          ? value.backup.retentionDays
          : null,
      latestRestorableTime: Number.isFinite(time)
        ? new Date(time).toISOString()
        : null,
      restoreVerified: false,
    },
  };
  safe.blockers = blockers(safe);
  if (safe.blockers.some((code) => !codes.includes(code)))
    throw new Error('invalid_report');
  return safe;
}

export function inspectCheckout(run = command) {
  return {
    sha: sha(run('git', ['rev-parse', 'HEAD'])),
    // Prevent status from refreshing/writing the production checkout's index.
    clean: run('git', ['--no-optional-locks', 'status', '--porcelain']) === '',
    onMain: run('git', ['branch', '--show-current']) === 'main',
  };
}

export async function collect(expected) {
  const require = createRequire(resolve(process.cwd(), 'package.json'));
  const report = {
    version: 1,
    kind: 'grihabandhu-postgres',
    deploymentReady: false,
    checkout: inspectCheckout(),
    databaseHostHash: null,
    database: null,
    backup: {
      available: false,
      reason: 'not_checked',
      retentionDays: null,
      latestRestorableTime: null,
      restoreVerified: false,
    },
  };
  try {
    // Use existing server configuration in-process; never print values or import the app.
    require('dotenv').config({ quiet: true });
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('configuration_unavailable');
    report.databaseHostHash = hash(new URL(connectionString).hostname);
    const { Client } = require('pg');
    report.database = await inspectPostgres(
      new Client({
        connectionString,
        connectionTimeoutMillis: 5000,
        query_timeout: 5000,
        application_name: 'read_only_deployment_preflight',
      }),
      expected,
    );
    report.backup = backupMetadata(connectionString);
  } catch {
    /* Emit a fixed unavailable state, never provider/SQL exception text. */
  }
  return sanitize(report, expected);
}

async function main() {
  try {
    if (process.argv[2] === '--manifest') {
      process.stdout.write(
        Buffer.from(JSON.stringify(manifest())).toString('base64'),
      );
      return;
    }
    const expected =
      process.argv[2] === '--render'
        ? manifest()
        : parseManifest(process.env.PREFLIGHT_MANIFEST);
    const report =
      process.argv[2] === '--render'
        ? sanitize(JSON.parse(readFileSync(process.argv[3], 'utf8')), expected)
        : await collect(expected);
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    process.exitCode = report.blockers.length ? 2 : 0;
  } catch {
    process.stdout.write(
      '{"deploymentReady":false,"error":"preflight_unavailable"}\n',
    );
    process.exitCode = 2;
  }
}

if (
  !process.argv[1] ||
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await main();
