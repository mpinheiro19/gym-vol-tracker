import { migrate, MIGRATIONS } from '../migrations';
import { createTestDriver, type TestDriver } from './nodeDriver';

let db: TestDriver;
beforeEach(() => {
  db = createTestDriver();
});
afterEach(() => db.close());

async function tables(): Promise<string[]> {
  const rows = await db.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  return rows.map((r) => r.name);
}

test('an empty database gets the version 1 schema', async () => {
  expect(await migrate(db)).toBe(1);

  expect(await tables()).toEqual(['catalog', 'meta', 'outbox', 'sets']);
  expect(await db.first('PRAGMA user_version')).toEqual({ user_version: 1 });
});

test('running again changes nothing', async () => {
  await migrate(db);
  await db.run("INSERT INTO meta (key, value) VALUES ('k', 'v')");

  expect(await migrate(db)).toBe(1);
  expect(await db.first('SELECT value FROM meta')).toEqual({ value: 'v' });
});

test('sync_state only takes the known values', async () => {
  await migrate(db);

  await expect(
    db.run(
      `INSERT INTO sets (client_id, exercise_id, exercise_name, load_type, weight_kg, reps,
        performed_at, updated_at, sync_state) VALUES ('a', 1, 'x', 'external', 1, 1, 't', 't', 'lost')`,
    ),
  ).rejects.toThrow(/CHECK/);
});

test('a failing step leaves the previous version in place', async () => {
  const broken = [
    ...MIGRATIONS,
    { version: 2, sql: 'CREATE TABLE extra (a); SELECT nope FROM x;' },
  ];

  await expect(migrate(db, broken)).rejects.toThrow();

  expect(await db.first('PRAGMA user_version')).toEqual({ user_version: 1 });
  expect(await tables()).not.toContain('extra');
});
