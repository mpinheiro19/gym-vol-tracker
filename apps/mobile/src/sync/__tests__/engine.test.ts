import { createTestDriver, type TestDriver } from '../../db/__tests__/nodeDriver';
import { migrate } from '../../db/migrations';
import { at, BENCH, payload, PULL_UP } from '../../local/__tests__/fixtures';
import { getMeta, setMeta } from '../../local/meta';
import { nextBatch, outboxEntry, upsertOutbox } from '../../local/outbox';
import {
  daySets,
  deleteSet,
  discardRejected,
  editSet,
  getSet,
  hasLocalData,
  mergeServerSets,
  pendingSummary,
  recordSet,
  type SetEdit,
} from '../../local/sets';
import { createSyncEngine, type Gate, type Schedule, type SyncEngine } from '../engine';
import { FakeServer } from './fakeServer';

let db: TestDriver;
let server: FakeServer;
let scheduled: { task: () => void; ms: number }[];
let engine: SyncEngine;
let access: Gate;

const schedule: Schedule = (task, ms) => {
  const item = { task, ms };
  scheduled.push(item);
  return () => {
    scheduled = scheduled.filter((s) => s !== item);
  };
};

beforeEach(async () => {
  db = createTestDriver();
  await migrate(db);
  server = new FakeServer();
  scheduled = [];
  access = 'open';
  engine = createSyncEngine({ db, api: server, schedule, gate: async () => access });
});
afterEach(() => {
  engine.dispose();
  db.close();
});

async function logOffline(count: number, fields = {}) {
  const items = Array.from({ length: count }, (_, i) =>
    payload({ performed_at: at(i), updated_at: at(i), ...fields }),
  );
  for (const item of items) await recordSet(db, item, BENCH);
  return items;
}

test('sets logged offline go in one batch when the network comes back, then a pull', async () => {
  server.mode = { kind: 'down' };
  const items = await logOffline(3);
  expect(await engine.run('saved')).toBe('retry');

  server.mode = { kind: 'up' };
  expect(await engine.run('network')).toBe('done');

  const sent = server.pushes.filter((_, i) => i > 0);
  expect(sent.map((b) => b.length)).toEqual([3]);
  for (const item of items) {
    expect(await getSet(db, item.client_id)).toMatchObject({
      sync_state: 'synced',
      effective_load_kg: 60,
    });
  }
  expect(server.pulls).toEqual([null]);
  expect(await pendingSummary(db)).toEqual({ pending: 0, errors: 0 });
});

test('150 entries go in batches of 100 and 50, in order', async () => {
  const items = await logOffline(150);

  await engine.run('open');

  expect(server.pushes.map((b) => b.length)).toEqual([100, 50]);
  expect(server.pushes.flat().map((s) => s.client_id)).toEqual(items.map((i) => i.client_id));
});

test('a refused item does not block the others nor the sets logged later', async () => {
  const [first] = await logOffline(1);
  const bad = payload({ weight_kg: -5, performed_at: at(1), updated_at: at(1) });
  await recordSet(db, bad, BENCH);
  const [, third] = await logOffline(2);

  expect(await engine.run('network')).toBe('done');

  expect(server.sets.has(first.client_id)).toBe(true);
  expect(server.sets.has(third.client_id)).toBe(true);
  expect(server.sets.has(bad.client_id)).toBe(false);
  expect(await getSet(db, bad.client_id)).toMatchObject({
    sync_state: 'error',
    error_code: 'negative_external_load',
  });
  expect(await pendingSummary(db)).toEqual({ pending: 0, errors: 1 });

  const later = payload({ exercise_id: PULL_UP.id, weight_kg: -20 });
  await recordSet(db, later, PULL_UP);
  await engine.run('saved');

  expect(server.pushes.at(-1)?.map((s) => s.client_id)).toEqual([later.client_id]);
  expect((await getSet(db, later.client_id))?.sync_state).toBe('synced');
});

test('a 409 is isolated item by item', async () => {
  const [mine, foreign, other] = await logOffline(3);
  server.foreign.add(foreign.client_id);

  expect(await engine.run('manual')).toBe('done');

  expect(await getSet(db, foreign.client_id)).toMatchObject({
    sync_state: 'error',
    error_code: 'client_id_conflict',
  });
  expect(server.sets.has(mine.client_id)).toBe(true);
  expect(server.sets.has(other.client_id)).toBe(true);
});

test('without network nothing leaves the queue and a retry is scheduled with backoff', async () => {
  server.mode = { kind: 'down' };
  await logOffline(2);

  await engine.run('saved');
  const [entry] = await nextBatch(db);
  expect(entry).toMatchObject({ attempts: 1, last_error: 'network' });
  expect(scheduled.map((s) => s.ms)).toEqual([2_000]);

  // The scheduled retry fires (4 s next), then a save during the wait (8 s next).
  const retry = scheduled.shift();
  retry?.task();
  await new Promise<void>((r) => setImmediate(() => r()));
  expect(scheduled.map((s) => s.ms)).toEqual([4_000]);
  await engine.run('saved');
  expect(scheduled.map((s) => s.ms)).toEqual([8_000]);

  // A manual tap starts over: the wait goes back to the first step.
  await engine.run('manual');
  expect(scheduled.map((s) => s.ms)).toEqual([2_000]);
  expect(await pendingSummary(db)).toEqual({ pending: 2, errors: 0 });
});

test('a lost answer after the server applied: the retry is ignored, nothing duplicated', async () => {
  const [item] = await logOffline(1);
  server.mode = { kind: 'loseAnswer' };

  expect(await engine.run('saved')).toBe('retry');
  expect((await getSet(db, item.client_id))?.sync_state).toBe('pending');

  expect(await engine.run('manual')).toBe('done');
  expect(server.sets.size).toBe(1);
  expect((await getSet(db, item.client_id))?.sync_state).toBe('synced');
});

test('two runs at the same time make a single push', async () => {
  await logOffline(2);

  const [a, b] = await Promise.all([engine.run('saved'), engine.run('foreground')]);

  expect([a, b]).toEqual(['done', 'done']);
  expect(server.pushes).toHaveLength(1);
});

test('a 401 stops the cycle: nothing deleted, nothing scheduled', async () => {
  await logOffline(2);
  server.mode = { kind: 'unauthorized' };

  expect(await engine.run('saved')).toBe('stopped');

  expect(scheduled).toEqual([]);
  expect(await pendingSummary(db)).toEqual({ pending: 2, errors: 0 });
});

test('the pull goes through every page and saves the cursor', async () => {
  server.pageSize = 2;
  for (let i = 0; i < 5; i++) server.write(payload({ performed_at: at(i), updated_at: at(i) }));

  await engine.run('open');

  expect(server.pulls).toEqual([null, '2', '4']);
  expect(await getMeta(db, 'pull_cursor')).toBe('5');
  expect(await daySets(db, new Date(at(-1)), new Date(at(60)))).toHaveLength(5);
});

test('reinstall: an empty device pulls the whole history, deletes included', async () => {
  const kept = payload();
  const removed = payload({ updated_at: at(1), deleted_at: at(1) });
  server.write(kept);
  server.write(removed);

  await engine.run('open');

  expect((await getSet(db, kept.client_id))?.sync_state).toBe('synced');
  expect((await getSet(db, removed.client_id))?.deleted_at).toBe(at(1));
  expect((await daySets(db, new Date(at(-1)), new Date(at(60)))).map((s) => s.client_id)).toEqual([
    kept.client_id,
  ]);
});

test('a later pull brings only what changed elsewhere', async () => {
  const item = payload();
  server.write(item);
  await engine.run('open');

  server.write({ ...item, weight_kg: 70, updated_at: at(5) });
  await engine.run('foreground');

  expect(server.pulls).toEqual([null, '1']);
  expect((await getSet(db, item.client_id))?.weight_kg).toBe(70);
});

test('an unreadable cursor starts the pull over', async () => {
  server.write(payload());
  await setMeta(db, 'pull_cursor', 'from-another-version');

  expect(await engine.run('open')).toBe('done');

  expect(server.pulls).toEqual(['from-another-version', null]);
});

test('blocked by the owner check, the engine does not call the API', async () => {
  await logOffline(1);
  access = 'blocked';

  expect(await engine.run('manual')).toBe('blocked');

  expect(server.pushes).toEqual([]);
  expect(server.pulls).toEqual([]);
  expect(scheduled).toEqual([]);
  expect(await hasLocalData(db)).toBe(true);
});

test('an owner check without an answer is retried later', async () => {
  await logOffline(1);
  access = 'unreachable';

  expect(await engine.run('open')).toBe('retry');
  expect(server.pushes).toEqual([]);
  expect(scheduled.map((s) => s.ms)).toEqual([2_000]);

  access = 'open';
  expect(await engine.run('network')).toBe('done');
  expect(await pendingSummary(db)).toEqual({ pending: 0, errors: 0 });
});

test('a version saved during the push stays queued', async () => {
  const [item] = await logOffline(1);
  const realPush = server.push.bind(server);
  server.push = async (batch) => {
    const answer = await realPush(batch);
    // The owner edits the set while the request is in flight (slice 005 path).
    await upsertOutbox(db, { ...item, reps: 12, updated_at: at(9) });
    server.push = realPush;
    return answer;
  };

  await engine.run('saved');

  expect(await outboxEntry(db, item.client_id)).toBeNull();
  expect(server.sets.get(item.client_id)?.reps).toBe(12);
});

test('listeners hear about changes', async () => {
  await logOffline(1);
  const listener = jest.fn();
  engine.subscribe(listener);

  await engine.run('saved');

  expect(listener).toHaveBeenCalled();
});

test('a cycle is announced once, whatever the number of pushes and pages', async () => {
  const cycles = jest.fn();
  engine.subscribeCycles(cycles);
  for (let i = 0; i < 5; i += 1) server.write(payload({ updated_at: at(i) }));
  server.pageSize = 2;
  await logOffline(150);

  await engine.run('open');

  expect(server.pushes.length).toBeGreaterThan(1);
  expect(server.pulls.length).toBeGreaterThan(1);
  expect(cycles.mock.calls).toEqual([['done']]);
});

test('a run asked for during a cycle is part of the same announcement', async () => {
  const cycles = jest.fn();
  engine.subscribeCycles(cycles);
  await logOffline(1);

  const first = engine.run('open');
  await Promise.all([first, engine.run('saved')]);

  expect(server.pulls).toHaveLength(2);
  expect(cycles.mock.calls).toEqual([['done']]);
});

test('a failed cycle is announced as retry, and nothing after unsubscribing', async () => {
  const cycles = jest.fn();
  const unsubscribe = engine.subscribeCycles(cycles);
  server.mode = { kind: 'down' };
  await engine.run('open');
  expect(cycles.mock.calls).toEqual([['retry']]);

  unsubscribe();
  await engine.run('manual');
  expect(cycles).toHaveBeenCalledTimes(1);
});

// Slice 005: edits and deletes are new versions in the outbox.

function change(fields: Partial<SetEdit['input']> = {}, exercise = BENCH): SetEdit {
  return {
    exercise,
    input: { weight_kg: 60, reps: 10, is_warmup: false, notes: null, ...fields },
    performed_at: at(0),
  };
}

test('edited twice before the sync: one push with one item, the last version', async () => {
  server.mode = { kind: 'down' };
  const [item] = await logOffline(1);
  await editSet(db, item.client_id, change({ reps: 8 }), new Date(at(1)));
  await editSet(db, item.client_id, change({ reps: 6 }), new Date(at(2)));
  server.pushes = [];

  server.mode = { kind: 'up' };
  expect(await engine.run('network')).toBe('done');

  expect(server.pushes).toHaveLength(1);
  expect(server.pushes[0]).toHaveLength(1);
  expect(server.sets.size).toBe(1);
  expect(server.sets.get(item.client_id)?.reps).toBe(6);
});

test('deleting a synced set sends the tombstone and the pull brings it back deleted', async () => {
  const [item] = await logOffline(1);
  await engine.run('saved');

  await deleteSet(db, item.client_id, new Date(at(5)));
  expect(await engine.run('saved')).toBe('done');

  expect(server.sets.get(item.client_id)?.deleted_at).toBe(at(5));
  expect(await getSet(db, item.client_id)).toMatchObject({
    deleted_at: at(5),
    sync_state: 'synced',
  });
  expect(await daySets(db, new Date(at(-60)), new Date(at(24 * 60)))).toEqual([]);
});

test('deleted before its first push: the server gets one set, already deleted', async () => {
  server.mode = { kind: 'down' };
  const [item] = await logOffline(1);
  await deleteSet(db, item.client_id, new Date(at(5)));

  server.mode = { kind: 'up' };
  await engine.run('network');

  expect(server.sets.size).toBe(1);
  expect(server.sets.get(item.client_id)?.deleted_at).toBe(at(5));
});

test('a refused set fixed by an edit syncs, and the errors go back to 0', async () => {
  const bad = payload({ exercise_id: PULL_UP.id, weight_kg: -80 });
  await recordSet(db, bad, PULL_UP);
  await engine.run('saved');
  expect(await pendingSummary(db)).toEqual({ pending: 0, errors: 1 });

  await editSet(db, bad.client_id, change({ weight_kg: -20 }, PULL_UP), new Date(at(5)));
  expect(await engine.run('saved')).toBe('done');

  expect(await getSet(db, bad.client_id)).toMatchObject({ sync_state: 'synced', weight_kg: -20 });
  expect(await pendingSummary(db)).toEqual({ pending: 0, errors: 0 });
});

test('a refused edit of a synced set cannot be discarded, but can be deleted (D5)', async () => {
  const item = payload({ exercise_id: PULL_UP.id, weight_kg: -20 });
  await recordSet(db, item, PULL_UP);
  await engine.run('saved');

  await editSet(db, item.client_id, change({ weight_kg: -85 }, PULL_UP), new Date(at(5)));
  await engine.run('saved');
  expect(await getSet(db, item.client_id)).toMatchObject({
    sync_state: 'error',
    error_code: 'assistance_exceeds_body_weight',
    pushed: true,
  });
  expect(await discardRejected(db, item.client_id)).toBe(false);

  await deleteSet(db, item.client_id, new Date(at(6)));
  expect(await engine.run('saved')).toBe('done');

  expect(server.sets.get(item.client_id)?.deleted_at).toBe(at(6));
  expect(await getSet(db, item.client_id)).toMatchObject({
    sync_state: 'synced',
    deleted_at: at(6),
  });
  expect(await pendingSummary(db)).toEqual({ pending: 0, errors: 0 });
});

test('a pull with an older server version keeps the pending edit and delete', async () => {
  const [edited, deleted] = await logOffline(2);
  await engine.run('saved');
  await editSet(db, edited.client_id, change({ reps: 3 }), new Date(at(5)));
  await deleteSet(db, deleted.client_id, new Date(at(5)));
  server.mode = { kind: 'down' };
  expect(await engine.run('saved')).toBe('retry');

  // The server still has the first versions: a day read (no cursor) brings them.
  await mergeServerSets(db, [...server.sets.values()]);

  expect(await getSet(db, edited.client_id)).toMatchObject({
    reps: 3,
    sync_state: 'pending',
    server_id: server.sets.get(edited.client_id)?.id,
  });
  expect((await getSet(db, deleted.client_id))?.deleted_at).toBe(at(5));
  expect(await nextBatch(db)).toHaveLength(2);
});

test('a delete during the push stays queued and reaches the server', async () => {
  const [item] = await logOffline(1);
  const realPush = server.push.bind(server);
  server.push = async (batch) => {
    const answer = await realPush(batch);
    await deleteSet(db, item.client_id, new Date(at(9)));
    server.push = realPush;
    return answer;
  };

  await engine.run('saved');

  expect(await outboxEntry(db, item.client_id)).toBeNull();
  expect(server.sets.get(item.client_id)?.deleted_at).toBe(at(9));
});

// Slice 007: the session ends while a request is in flight.

test('disposed during a push: nothing else is sent, saved or scheduled', async () => {
  await logOffline(150);
  const realPush = server.push.bind(server);
  server.push = async (batch) => {
    const answer = await realPush(batch);
    engine.dispose();
    return answer;
  };

  expect(await engine.run('open')).toBe('stopped');

  expect(server.pushes).toHaveLength(1);
  expect(server.pulls).toEqual([]);
  expect(await pendingSummary(db)).toEqual({ pending: 150, errors: 0 });
  expect(scheduled).toEqual([]);
});

test('disposed during a failed push: no attempt is counted and no retry is scheduled', async () => {
  await logOffline(1);
  server.push = async () => {
    engine.dispose();
    return { kind: 'failed', message: 'network' };
  };

  expect(await engine.run('open')).toBe('stopped');

  expect((await nextBatch(db))[0].attempts).toBe(0);
  expect(scheduled).toEqual([]);
});

test('disposed while isolating a conflict: the other items are not sent', async () => {
  const [first] = await logOffline(3);
  server.foreign.add(first.client_id);
  const realPush = server.push.bind(server);
  server.push = async (batch) => {
    const answer = await realPush(batch);
    if (batch.length === 1) engine.dispose();
    return answer;
  };

  expect(await engine.run('open')).toBe('stopped');

  expect(server.pushes.map((b) => b.length)).toEqual([3, 1]);
  expect(await pendingSummary(db)).toEqual({ pending: 3, errors: 0 });
});

test('disposed during a pull: the page and the cursor are not saved', async () => {
  server.pageSize = 2;
  for (let i = 0; i < 5; i++) server.write(payload({ performed_at: at(i), updated_at: at(i) }));
  const realPull = server.pull.bind(server);
  server.pull = async (since) => {
    const answer = await realPull(since);
    if (since !== null) engine.dispose();
    return answer;
  };

  expect(await engine.run('open')).toBe('stopped');

  expect(server.pulls).toEqual([null, '2']);
  expect(await getMeta(db, 'pull_cursor')).toBe('2');
  expect(await daySets(db, new Date(at(-1)), new Date(at(60)))).toHaveLength(2);
  expect(scheduled).toEqual([]);
});
