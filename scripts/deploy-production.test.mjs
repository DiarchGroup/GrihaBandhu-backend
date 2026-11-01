import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { deploy } from './deploy-production.mjs';

const sha = 'a'.repeat(40);
const secret = 'PRIVATE_DATABASE_CANARY';
function fixture() {
  const parent = mkdtempSync(resolve(tmpdir(), 'deploy-test-'));
  const root = resolve(parent, 'checkout');
  mkdirSync(root);
  mkdirSync(resolve(root, 'scripts'));
  for (const [name, source] of Object.entries({
    dotenv: `exports.parse = () => ({ DATABASE_URL: 'postgresql://u:${secret}@database.invalid/db?sslmode=no-verify', PORT: '3000' });`,
    pg: 'exports.Client = class {};',
  })) {
    mkdirSync(resolve(root, 'node_modules', name), { recursive: true });
    writeFileSync(resolve(root, 'node_modules', name, 'index.js'), source);
  }
  writeFileSync(resolve(root, 'package.json'), '{}');
  writeFileSync(resolve(root, '.env'), '');
  writeFileSync(
    resolve(root, 'state.json'),
    JSON.stringify({
      historyPresent: true,
      failed: [],
      checksumMismatch: [],
      unknownAppliedCount: 0,
    }),
  );
  writeFileSync(
    resolve(root, 'scripts/production-preflight.mjs'),
    `import {readFileSync} from 'node:fs'; export const manifest = () => ({}); export const inspectPostgres = async () => JSON.parse(readFileSync(new URL('../state.json', import.meta.url)));`,
  );
  const calls = [];
  const run = (file, args, options) => {
    const command = [file, ...args].join(' ');
    calls.push(command);
    if (file === 'git' && args[0] === 'branch') return 'main';
    if (file === 'git' && args[0] === 'rev-parse') return sha;
    if (file === 'pg_dump') {
      assert.equal(options.env.PGSSLMODE, 'require');
      assert.equal(options.env.PGPASSWORD, secret);
      assert.ok(!args.join(' ').includes(secret));
      writeFileSync(args[2], 'backup');
    }
    if (file === 'pg_restore') return '; Archive\nTABLE DATA public projects';
    if (file === 'curl') return '{"status":"ok"}';
    return '';
  };
  return {
    root,
    calls,
    run,
    close: () => rmSync(parent, { recursive: true, force: true }),
  };
}

test('backup and archive verification precede build, migration, restart and health', async () => {
  const f = fixture();
  try {
    await deploy(sha, f.root, f.run);
    assert.ok(
      f.calls.some((call) => call.startsWith('pg_restore --file=/dev/null')),
    );
    const positions = [
      'pg_dump',
      'pg_restore',
      'pnpm install',
      'pnpm run build',
      'pnpm exec prisma migrate deploy',
      'pnpm exec prisma migrate status',
      'pm2 restart',
      'curl',
    ].map((prefix) => f.calls.findIndex((call) => call.startsWith(prefix)));
    assert.ok(
      positions.every(
        (value, index) =>
          value >= 0 && (!index || value > positions[index - 1]),
      ),
    );
  } finally {
    f.close();
  }
});

for (const failure of [
  'pg_dump',
  'pg_restore',
  'pnpm install',
  'pnpm run build',
  'pnpm exec prisma migrate deploy',
  'pnpm exec prisma migrate status',
  'pm2 restart',
  'curl',
]) {
  test(`${failure} failure prevents every later deployment step and redacts errors`, async () => {
    const f = fixture();
    try {
      await assert.rejects(
        deploy(sha, f.root, (file, args, options) => {
          if ([file, ...args].join(' ').startsWith(failure)) {
            f.calls.push(failure);
            throw new Error(secret);
          }
          return f.run(file, args, options);
        }),
        (error) =>
          !error.message.includes(secret) &&
          error.message.includes('Deployment stopped'),
      );
      assert.equal(f.calls.at(-1), failure);
    } finally {
      f.close();
    }
  });
}

test('build failure reports redacted output; database step failures stay silent', async () => {
  const fail = (prefix) => async () => {
    const f = fixture();
    try {
      await deploy(sha, f.root, (file, args, options) => {
        if ([file, ...args].join(' ').startsWith(prefix))
          throw Object.assign(new Error('Command failed'), {
            status: 1,
            signal: null,
            stdout: 'src/a.ts:1:1 - error TS2307: missing module',
            stderr: `postgresql://u:${secret}@database.invalid/db\nJavaScript heap out of memory`,
          });
        return f.run(file, args, options);
      });
    } catch (error) {
      return error.message;
    } finally {
      f.close();
    }
  };
  const build = await fail('pnpm run build')();
  assert.match(build, /Deployment stopped: install and build/);
  assert.match(build, /exit status 1/);
  assert.match(build, /TS2307/);
  assert.match(build, /heap out of memory/);
  assert.ok(!build.includes(secret));
  assert.ok(!build.includes('u:'));
  const migrate = await fail('pnpm exec prisma migrate deploy')();
  assert.match(migrate, /Deployment stopped: apply migrations/);
  assert.ok(!migrate.includes('heap') && !migrate.includes(secret));
});

for (const condition of [
  'dirty',
  'branch',
  'stale',
  'failed',
  'checksum',
  'unknown',
  'empty',
  'bad-catalog',
  'bad-health',
]) {
  test(`refuses ${condition} without claiming success`, async () => {
    const f = fixture();
    try {
      if (['failed', 'checksum', 'unknown'].includes(condition))
        writeFileSync(
          resolve(f.root, 'state.json'),
          JSON.stringify({
            historyPresent: true,
            failed: condition === 'failed' ? ['m'] : [],
            checksumMismatch: condition === 'checksum' ? ['m'] : [],
            unknownAppliedCount: condition === 'unknown' ? 1 : 0,
          }),
        );
      await assert.rejects(
        deploy(sha, f.root, (file, args, options) => {
          if (file === 'git' && args[0] === 'status' && condition === 'dirty')
            return ' M unrelated';
          if (file === 'git' && args[0] === 'branch' && condition === 'branch')
            return 'feature';
          if (
            file === 'git' &&
            args[1] === 'origin/main' &&
            condition === 'stale'
          )
            return 'b'.repeat(40);
          const result = f.run(file, args, options);
          if (file === 'pg_dump' && condition === 'empty')
            writeFileSync(args[2], '');
          if (file === 'pg_restore' && condition === 'bad-catalog')
            return 'not an archive';
          if (file === 'curl' && condition === 'bad-health')
            return '{"status":"error"}';
          return result;
        }),
      );
      if (condition !== 'bad-health')
        assert.ok(!f.calls.some((call) => call.startsWith('pm2')));
    } finally {
      f.close();
    }
  });
}

test('invalid commit cannot execute commands; workflows serialize main releases after verification', async () => {
  await assert.rejects(
    deploy('main; whoami', '.', () => assert.fail('executed')),
  );
  const workflow = readFileSync('.github/workflows/cd.yml', 'utf8');
  assert.match(workflow, /push:\n\s+branches: \[main\]/);
  assert.match(workflow, /needs: validate/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /flock -n/);
  assert.match(workflow, /github.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /scripts\/deploy-production.mjs/);
});
