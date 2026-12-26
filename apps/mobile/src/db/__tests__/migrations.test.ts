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

test('an empty database gets the latest schema', async () => {
  expect(await migrate(db)).toBe(4);

  expect(await tables()).toEqual(['catalog', 'meta', 'outbox', 'sets', 'week_metrics']);
  expect(await db.first('PRAGMA user_version')).toEqual({ user_version: 4 });
  expect(
    await db.first("SELECT name FROM sqlite_master WHERE name = 'ix_sets_exercise_performed'"),
  ).toEqual({ name: 'ix_sets_exercise_performed' });
});

test('running again changes nothing', async () => {
  await migrate(db);
  await db.run("INSERT INTO meta (key, value) VALUES ('k', 'v')");

  expect(await migrate(db)).toBe(4);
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
    { version: 5, sql: 'CREATE TABLE extra (a); SELECT nope FROM x;' },
  ];

  await expect(migrate(db, broken)).rejects.toThrow();

  expect(await db.first('PRAGMA user_version')).toEqual({ user_version: 4 });
  expect(await tables()).not.toContain('extra');
});

test('version 2 marks as pushed the sets of a version 1 database that reached the server', async () => {
  await migrate(db, MIGRATIONS.slice(0, 1));
  const insert = (clientId: string, serverId: number | null, state: string) =>
    db.run(
      `INSERT INTO sets (client_id, server_id, exercise_id, exercise_name, load_type, weight_kg,
        reps, performed_at, updated_at, sync_state) VALUES (?, ?, 1, 'x', 'external', 1, 1, 't', 't', ?)`,
      [clientId, serverId, state],
    );
  await insert('synced', 1, 'synced');
  await insert('synced-no-id', null, 'synced');
  await insert('pending-with-id', 2, 'pending');
  await insert('pending', null, 'pending');
  await insert('error-with-id', 3, 'error');
  await insert('error', null, 'error');

  expect(await migrate(db, MIGRATIONS.slice(0, 2))).toBe(2);

  const rows = await db.all<{ client_id: string; pushed: number }>(
    'SELECT client_id, pushed FROM sets ORDER BY rowid',
  );
  expect(rows).toEqual([
    { client_id: 'synced', pushed: 1 },
    { client_id: 'synced-no-id', pushed: 1 },
    { client_id: 'pending-with-id', pushed: 1 },
    { client_id: 'pending', pushed: 0 },
    { client_id: 'error-with-id', pushed: 1 },
    { client_id: 'error', pushed: 0 },
  ]);
  expect(await migrate(db, MIGRATIONS.slice(0, 2))).toBe(2);
  expect(await db.all('SELECT client_id, pushed FROM sets ORDER BY rowid')).toEqual(rows);
});

test('version 3 keeps the sets and the outbox of a version 2 database', async () => {
  await migrate(db, MIGRATIONS.slice(0, 2));
  await db.run(
    `INSERT INTO sets (client_id, exercise_id, exercise_name, load_type, weight_kg, reps,
      performed_at, updated_at, sync_state) VALUES ('a', 1, 'x', 'external', 60, 10, 't', 't', 'pending')`,
  );
  await db.run(
    "INSERT INTO outbox (client_id, payload, updated_at, created_at) VALUES ('a', '{}', 't', 't')",
  );
  const sets = await db.all('SELECT * FROM sets');
  const outbox = await db.all('SELECT * FROM outbox');

  expect(await migrate(db)).toBe(4);

  expect(await db.all('SELECT * FROM sets')).toEqual(sets);
  expect(await db.all('SELECT * FROM outbox')).toEqual(outbox);
  expect(await db.all('SELECT * FROM week_metrics')).toEqual([]);
});

test('version 4 downloads the synced sets again and keeps what is only on the device', async () => {
  await migrate(db, MIGRATIONS.slice(0, 3));
  const insert = async (clientId: string, state: string, queued: boolean, deleted = false) => {
    await db.run(
      `INSERT INTO sets (client_id, exercise_id, exercise_name, load_type, weight_kg, reps,
        performed_at, updated_at, deleted_at, sync_state, pushed)
       VALUES (?, 1, 'x', 'external', 60, 10, 't', 't', ?, ?, 1)`,
      [clientId, deleted ? 't' : null, state],
    );
    if (!queued) return;
    await db.run(
      `INSERT INTO outbox (client_id, payload, updated_at, created_at, rejected_code)
       VALUES (?, '{}', 't', 't', ?)`,
      [clientId, state === 'error' ? 'invalid' : null],
    );
  };
  await insert('synced', 'synced', false);
  await insert('synced-deleted', 'synced', false, true);
  await insert('pending', 'pending', true);
  await insert('pending-delete', 'pending', true, true);
  await insert('error', 'error', true);
  // Should not exist, but a queued set is never lost.
  await insert('synced-queued', 'synced', true);
  await db.run("INSERT INTO meta (key, value) VALUES ('owner_user_id', '1'), ('pull_cursor', 'c')");
  await db.run("INSERT INTO week_metrics (user_id, metrics, fetched_at) VALUES ('1', '{}', 't')");
  const kept = await db.all(
    'SELECT * FROM sets WHERE client_id IN (SELECT client_id FROM outbox) ORDER BY client_id',
  );
  const outbox = await db.all('SELECT * FROM outbox');

  expect(await migrate(db)).toBe(4);

  expect(kept).toHaveLength(4);
  expect(await db.all('SELECT * FROM sets ORDER BY client_id')).toEqual(kept);
  expect(await db.all('SELECT * FROM outbox')).toEqual(outbox);
  expect(await db.all('SELECT * FROM meta')).toEqual([{ key: 'owner_user_id', value: '1' }]);
  expect(await db.all('SELECT * FROM week_metrics')).toEqual([]);
});
