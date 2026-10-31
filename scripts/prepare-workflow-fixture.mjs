import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import pg from 'pg';

const defaultMigrations = fileURLToPath(
  new URL('../prisma/migrations/', import.meta.url),
);

/** This helper never reads .env, resets an existing database or accepts a remote target. */
export function validateFixtureUrl(value) {
  if (!value)
    throw new Error(
      'WORKFLOW_FIXTURE_DATABASE_URL must explicitly select a fresh disposable fixture database',
    );
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid workflow fixture database URL');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    url.port !== '5439' ||
    url.pathname !== '/grihabandhu_fixture' ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'Workflow setup requires localhost:5439/grihabandhu_fixture with no connection overrides',
    );
  }
  return value;
}

export async function prepareFixtureDatabase({
  url,
  migrationsDirectory = defaultMigrations,
  clientFactory = (options) => new pg.Client(options),
}) {
  validateFixtureUrl(url);
  const entries = await readdir(migrationsDirectory, { withFileTypes: true });
  const migrations = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => ({
        name: entry.name,
        sql: await readFile(
          resolve(migrationsDirectory, entry.name, 'migration.sql'),
          'utf8',
        ),
      })),
  );
  migrations.sort((a, b) => a.name.localeCompare(b.name));
  if (!migrations.length) throw new Error('No fixture migrations found');
  const client = clientFactory({
    connectionString: url,
    application_name: 'grihabandhu-fixture-setup',
    connectionTimeoutMillis: 5000,
    statement_timeout: 60000,
  });
  let transaction = false;
  try {
    await client.connect();
    await client.query('BEGIN');
    transaction = true;
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('grihabandhu-workflow-fixture-schema'))",
    );
    const result = await client.query(
      "SELECT count(*)::int AS objects FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'",
    );
    if (result.rows[0]?.objects !== 0)
      throw new Error(
        'Fixture database is not empty; create a fresh disposable database instead of resetting it',
      );
    for (const migration of migrations) await client.query(migration.sql);
    await client.query('COMMIT');
    transaction = false;
    return { migrations: migrations.map((migration) => migration.name) };
  } catch (error) {
    if (transaction) await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  prepareFixtureDatabase({ url: process.env.WORKFLOW_FIXTURE_DATABASE_URL })
    .then((result) => {
      process.stdout.write(
        `Applied ${result.migrations.length} migrations to the fresh isolated workflow fixture.\n`,
      );
    })
    .catch((error) => {
      process.stderr.write(
        `Workflow fixture setup failed: ${error instanceof Error ? error.message : 'unknown error'}\n`,
      );
      process.exitCode = 1;
    });
}
