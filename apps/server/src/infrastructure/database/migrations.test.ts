import { afterEach, expect, test } from 'bun:test';

import { createDatabase } from './connection.ts';
import { migrationSource } from './migrations/index.ts';

type Table = { rows: Record<string, unknown>[]; foreignKeys: string[] };
type Snapshot = Map<string, Table>;

const db = createDatabase(':memory:');
afterEach(() => db.destroy());

async function tableNames(): Promise<string[]> {
  const tables: { name: string }[] = await db.raw(`
    SELECT name FROM sqlite_master WHERE type = 'table'
      AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'knex_%' AND name NOT LIKE 'message_search%'`);
  return tables.map(({ name }) => name);
}

/** Two rows per table holding their number in every column, so each foreign key points to an existing row. */
async function seed(): Promise<void> {
  const tables = await tableNames();
  await db.raw('PRAGMA foreign_keys = OFF');
  for (const table of tables) await db(table).delete();
  for (const table of tables) {
    const columns: { name: string }[] = await db.raw(`PRAGMA table_info(${table})`);
    for (const value of ['1', '2']) {
      const row = Object.fromEntries(columns.map(({ name }) => [name, value]));
      await db(table).insert(table === 'messages' ? { ...row, content: '{"parts":[]}' } : row);
    }
  }
  await db.raw('PRAGMA foreign_keys = ON');
}

async function snapshot(): Promise<Snapshot> {
  const tables: Snapshot = new Map();
  for (const table of await tableNames()) {
    const foreignKeys: { from: string }[] = await db.raw(`PRAGMA foreign_key_list(${table})`);
    tables.set(table, { rows: await db(table).select(), foreignKeys: foreignKeys.map(({ from }) => from) });
  }
  return tables;
}

const valuesOf = ({ rows }: Table, column: string) => JSON.stringify(rows.map((row) => row[column]).toSorted());

function lossesBetween(before: Snapshot, after: Snapshot): string[] {
  return [...before].flatMap(([name, old]) => {
    const current = after.get(name);
    if (!current) return [];
    if (current.rows.length !== old.rows.length) return [`${name}: ${old.rows.length} -> ${current.rows.length} rows`];
    return old.foreignKeys
      .filter((column) => current.rows.every((row) => column in row))
      .filter((column) => valuesOf(current, column) !== valuesOf(old, column))
      .map((column) => `${name}: ${column} changed`);
  });
}

// knex rebuilds a table to drop a column: dropping the old one fires the foreign keys that cascade from it.
test('applying then rolling back each migration keeps the rows and their links', async () => {
  const losses: string[] = [];
  for (const migration of await migrationSource.getMigrations([])) {
    await seed();
    const before = await snapshot();
    await db.migrate.up();
    const applied = await snapshot();
    await db.migrate.down();
    const rolledBack = await snapshot();
    await db.migrate.up();
    losses.push(
      ...lossesBetween(before, applied).map((loss) => `${migration} up, ${loss}`),
      ...lossesBetween(applied, rolledBack).map((loss) => `${migration} down, ${loss}`),
    );
  }
  expect(losses).toEqual([]);
});
