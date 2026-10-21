import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function deploy(
  sha,
  root = process.cwd(),
  execute = execFileSync,
) {
  if (!/^[a-f0-9]{40}$/.test(sha || ''))
    throw new Error('Invalid release commit');
  process.umask(0o077);
  let step;
  // Capture provider output: database errors may include credentials.
  const run = (file, args, options = {}) =>
    execute(file, args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 600000,
      ...options,
    }).trim();
  try {
    step = 'clean main checkout';
    if (
      run('git', ['status', '--porcelain']) ||
      run('git', ['branch', '--show-current']) !== 'main'
    )
      throw new Error();
    const before = run('git', ['rev-parse', 'HEAD']);
    step = 'fetch exact main commit';
    run('git', ['fetch', 'origin', 'main']);
    if (run('git', ['rev-parse', 'origin/main']) !== sha) throw new Error();
    run('git', ['merge', '--ff-only', sha]);

    const require = createRequire(resolve(root, 'package.json'));
    const configuration = require('dotenv').parse(
      readFileSync(resolve(root, '.env')),
    );
    const databaseUrl = process.env.DATABASE_URL || configuration.DATABASE_URL;
    const url = new URL(databaseUrl);
    const port = process.env.PORT || configuration.PORT || '3000';
    if (!/^\d+$/.test(port) || +port < 1 || +port > 65535) throw new Error();

    step = 'migration history check';
    const { inspectPostgres, manifest } = await import(
      pathToFileURL(resolve(root, 'scripts/production-preflight.mjs'))
    );
    const { Client } = require('pg');
    const database = await inspectPostgres(
      new Client({
        connectionString: databaseUrl,
        connectionTimeoutMillis: 5000,
        query_timeout: 5000,
      }),
      manifest(root),
    );
    if (
      !database.historyPresent ||
      database.failed.length ||
      database.checksumMismatch.length ||
      database.unknownAppliedCount
    )
      throw new Error();

    step = 'database and application backup';
    const backups = resolve(root, '../grihabandhu-backups');
    mkdirSync(backups, { recursive: true, mode: 0o700 });
    chmodSync(backups, 0o700);
    const backup = mkdtempSync(resolve(backups, `${sha}-`));
    writeFileSync(resolve(backup, 'commit-before'), before + '\n');
    run('git', [
      'archive',
      '--format=tar.gz',
      '--output=' + resolve(backup, 'source-before.tar.gz'),
      before,
    ]);
    run('tar', ['-czf', resolve(backup, 'backend-before.tar.gz'), 'dist']);
    // libpq calls the existing driver's no-verify TLS mode "require".
    const sslmode = url.searchParams.get('sslmode');
    run(
      'pg_dump',
      ['--format=custom', '--file', resolve(backup, 'database-before.dump')],
      {
        env: {
          ...process.env,
          PGHOST: url.hostname,
          PGPORT: url.port || '5432',
          PGUSER: decodeURIComponent(url.username),
          PGPASSWORD: decodeURIComponent(url.password),
          PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
          PGCONNECT_TIMEOUT: '10',
          PGSSLMODE: sslmode === 'no-verify' ? 'require' : sslmode || 'require',
        },
      },
    );
    if (!statSync(resolve(backup, 'database-before.dump')).size)
      throw new Error();
    const catalog = run('pg_restore', [
      '--list',
      resolve(backup, 'database-before.dump'),
    ]);
    if (!catalog.includes('TABLE DATA')) throw new Error();
    run('pg_restore', [
      '--file=/dev/null',
      resolve(backup, 'database-before.dump'),
    ]);
    writeFileSync(resolve(backup, 'restore-catalog.txt'), catalog);
    console.log(`Recovery backup: ${backup}`);

    step = 'install and build';
    run('pnpm', ['install', '--frozen-lockfile'], {
      env: { ...process.env, CI: 'true' },
    });
    run('pnpm', ['run', 'build']);
    step = 'apply migrations';
    run('pnpm', ['exec', 'prisma', 'migrate', 'deploy']);
    run('pnpm', ['exec', 'prisma', 'migrate', 'status']);
    step = 'restart backend';
    run('pm2', ['restart', 'grihabandhu']);
    step = 'backend health check';
    const health = run('curl', [
      '--fail',
      '--silent',
      '--show-error',
      '--retry',
      '10',
      '--retry-all-errors',
      '--retry-delay',
      '2',
      '--max-time',
      '5',
      `http://127.0.0.1:${port}/api/v1/health`,
    ]);
    if (JSON.parse(health).status !== 'ok') throw new Error();
    console.log(`Backend healthy at ${sha}`);
  } catch {
    throw new Error(
      `Deployment stopped: ${step}. Retain backups; do not reset or restore the database automatically.`,
    );
  }
}

if (
  process.argv[1] === '-' ||
  import.meta.url === pathToFileURL(process.argv[1] || '').href
) {
  deploy(process.argv[2]).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
