import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  prepareFixtureDatabase,
  validateFixtureUrl,
} from './prepare-workflow-fixture.mjs';

const url = 'postgresql://fixture:fixture@127.0.0.1:5439/grihabandhu_fixture';
test('fixture setup rejects remote/shared/overridden targets before creating a client', async () => {
  for (const target of [
    undefined,
    '',
    'invalid',
    url.replace('127.0.0.1', 'db.example.test'),
    url.replace('5439', '5432'),
    url.replace('grihabandhu_fixture', 'production'),
    `${url}?host=db.example.test`,
    `${url}#override`,
    url.replace('postgresql:', 'https:'),
  ]) {
    assert.throws(() => validateFixtureUrl(target));
    await assert.rejects(
      prepareFixtureDatabase({
        url: target,
        clientFactory: () => {
          throw new Error('must not construct client');
        },
      }),
      (error) => !error.message.includes('must not construct client'),
    );
  }
  assert.equal(validateFixtureUrl(url), url);
});

async function fixture(options, run) {
  const folder = await mkdtemp(join(tmpdir(), 'grb-fixture-migrations-'));
  for (const [name, sql] of [
    ['002_second', 'SECOND'],
    ['001_first', 'FIRST'],
  ]) {
    await mkdir(join(folder, name));
    await writeFile(join(folder, name, 'migration.sql'), sql);
  }
  const statements = [];
  const client = {
    connect: async () => {
      statements.push('CONNECT');
    },
    end: async () => {
      statements.push('END');
    },
    query: async (sql) => {
      statements.push(sql);
      if (sql.includes('pg_class'))
        return { rows: [{ objects: options.objects ?? 0 }] };
      if (sql === options.failSql) throw new Error('fixture migration failed');
      return { rows: [] };
    },
  };
  try {
    await run({ folder, statements, client });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
test('nonempty databases are refused without applying migration SQL', async () =>
  fixture({ objects: 1 }, async ({ folder, statements, client }) => {
    await assert.rejects(
      prepareFixtureDatabase({
        url,
        migrationsDirectory: folder,
        clientFactory: () => client,
      }),
      /not empty/,
    );
    assert(!statements.includes('FIRST'));
    assert(!statements.includes('SECOND'));
    assert.deepEqual(statements.slice(-2), ['ROLLBACK', 'END']);
  }));
test('migrations apply in deterministic order and commit only after all SQL succeeds', async () =>
  fixture({}, async ({ folder, statements, client }) => {
    assert.deepEqual(
      (
        await prepareFixtureDatabase({
          url,
          migrationsDirectory: folder,
          clientFactory: () => client,
        })
      ).migrations,
      ['001_first', '002_second'],
    );
    assert.deepEqual(statements.slice(-4), [
      'FIRST',
      'SECOND',
      'COMMIT',
      'END',
    ]);
  }));
test('failed migration rolls back and closes the connection', async () =>
  fixture({ failSql: 'SECOND' }, async ({ folder, statements, client }) => {
    await assert.rejects(
      prepareFixtureDatabase({
        url,
        migrationsDirectory: folder,
        clientFactory: () => client,
      }),
      /fixture migration failed/,
    );
    assert(!statements.includes('COMMIT'));
    assert.deepEqual(statements.slice(-2), ['ROLLBACK', 'END']);
  }));
