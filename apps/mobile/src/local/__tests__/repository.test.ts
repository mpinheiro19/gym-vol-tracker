import { createTestDriver, type TestDriver } from '../../db/__tests__/nodeDriver';
import { migrate } from '../../db/migrations';
import { readCatalog, writeCatalog } from '../catalog';
import { getMeta, setMeta } from '../meta';
import {
  markRejected,
  markSynced,
  nextBatch,
  outboxEntry,
  recordFailure,
  upsertOutbox,
} from '../outbox';
import {
  daySets,
  discardRejected,
  getSet,
  hasLocalData,
  mergeServerSets,
  pendingSummary,
  recordSet,
} from '../sets';
import { at, BENCH, payload, PULL_UP, serverSet } from './fixtures';

let db: TestDriver;
beforeEach(async () => {
  db = createTestDriver();
  await migrate(db);
});
afterEach(() => db.close());

const DAY = [new Date(at(-60)), new Date(at(24 * 60))] as const;

describe('recordSet', () => {
  test('stores the set as pending with its outbox entry', async () => {
    const item = payload({ notes: 'leve', is_warmup: true });

    await recordSet(db, item, BENCH);

    const set = await getSet(db, item.client_id);
    expect(set).toMatchObject({
      pushed: false,
      exercise_name: BENCH.name,
      load_type: 'external',
      sync_state: 'pending',
      effective_load_kg: null,
      is_warmup: true,
      notes: 'leve',
    });
    const [entry] = await nextBatch(db);
    expect(entry).toMatchObject({ client_id: item.client_id, attempts: 0, rejected_code: null });
    expect(entry.payload).toEqual(item);
  });

  test('a failure in the outbox insert leaves no set behind', async () => {
    const item = payload();
    db.failNext('INSERT INTO outbox');

    await expect(recordSet(db, item, BENCH)).rejects.toThrow('forced failure');

    expect(await getSet(db, item.client_id)).toBeNull();
    expect(await hasLocalData(db)).toBe(false);
  });

  test('dates are stored in ISO UTC with milliseconds', async () => {
    const item = payload({ performed_at: '2026-12-20T09:00:00-03:00' });

    await recordSet(db, item, BENCH);

    expect((await getSet(db, item.client_id))?.performed_at).toBe('2026-12-20T12:00:00.000Z');
  });
});

describe('outbox', () => {
  test('a newer version keeps the position and clears the refusal', async () => {
    const first = payload();
    const second = payload();
    await recordSet(db, first, BENCH);
    await recordSet(db, second, BENCH);
    await markRejected(db, { client_id: first.client_id, updated_at: at(0) }, 'x');
    await recordFailure(db, [1], 'offline');

    await upsertOutbox(db, { ...first, weight_kg: 62, updated_at: at(1) });

    const batch = await nextBatch(db);
    expect(batch.map((e) => e.client_id)).toEqual([first.client_id, second.client_id]);
    expect(batch[0]).toMatchObject({ attempts: 0, rejected_code: null, updated_at: at(1) });
    expect(batch[0].payload.weight_kg).toBe(62);
  });

  test('batches follow the order and the limit', async () => {
    const items = Array.from({ length: 101 }, () => payload());
    for (const item of items) await recordSet(db, item, BENCH);

    const first = await nextBatch(db);
    await markSynced(db, first);
    const second = await nextBatch(db);

    expect(first.map((e) => e.client_id)).toEqual(items.slice(0, 100).map((i) => i.client_id));
    expect(second.map((e) => e.client_id)).toEqual([items[100].client_id]);
  });

  test('refused entries leave the batches', async () => {
    const bad = payload();
    const good = payload();
    await recordSet(db, bad, BENCH);
    await recordSet(db, good, BENCH);

    await markRejected(db, { client_id: bad.client_id, updated_at: at(0) }, 'negative');

    expect((await nextBatch(db)).map((e) => e.client_id)).toEqual([good.client_id]);
    expect(await getSet(db, bad.client_id)).toMatchObject({
      sync_state: 'error',
      error_code: 'negative',
    });
    expect(await pendingSummary(db)).toEqual({ pending: 1, errors: 1 });
  });

  test('markSynced keeps a version saved during the push', async () => {
    const item = payload();
    await recordSet(db, item, BENCH);
    const [sent] = await nextBatch(db);
    await upsertOutbox(db, { ...item, reps: 12, updated_at: at(1) });

    await markSynced(db, [sent]);

    expect((await outboxEntry(db, item.client_id))?.updated_at).toBe(at(1));
    expect(await getSet(db, item.client_id)).toMatchObject({ sync_state: 'pending', pushed: true });
  });

  test('markSynced empties the queue and marks the set', async () => {
    const item = payload();
    await recordSet(db, item, BENCH);

    await markSynced(db, await nextBatch(db));

    expect(await nextBatch(db)).toEqual([]);
    expect(await getSet(db, item.client_id)).toMatchObject({ sync_state: 'synced', pushed: true });
    expect(await pendingSummary(db)).toEqual({ pending: 0, errors: 0 });
  });

  test('recordFailure counts attempts', async () => {
    await recordSet(db, payload(), BENCH);
    const [entry] = await nextBatch(db);

    await recordFailure(db, [entry.seq], 'network');
    await recordFailure(db, [entry.seq], 'timeout');

    expect(await nextBatch(db)).toEqual([
      expect.objectContaining({ attempts: 2, last_error: 'timeout' }),
    ]);
  });
});

describe('discardRejected', () => {
  test('removes a refused set and its entry', async () => {
    const item = payload();
    await recordSet(db, item, BENCH);
    await markRejected(db, { client_id: item.client_id, updated_at: at(0) }, 'x');

    expect(await discardRejected(db, item.client_id)).toBe(true);

    expect(await hasLocalData(db)).toBe(false);
  });

  test('refuses pending and synced sets', async () => {
    const pending = payload();
    await recordSet(db, pending, BENCH);
    const synced = payload();
    await mergeServerSets(db, [serverSet(synced)]);

    expect(await discardRejected(db, pending.client_id)).toBe(false);
    expect(await discardRejected(db, synced.client_id)).toBe(false);
    expect(await getSet(db, pending.client_id)).not.toBeNull();
    expect(await getSet(db, synced.client_id)).not.toBeNull();
  });

  test('refuses a refused set whose earlier version reached the server (plan P3)', async () => {
    const item = payload();
    await recordSet(db, item, BENCH);
    await markSynced(db, await nextBatch(db));
    const edit = { ...item, weight_kg: -5, updated_at: at(1) };
    await upsertOutbox(db, edit);
    await markRejected(db, { client_id: item.client_id, updated_at: at(1) }, 'x');
    expect(await getSet(db, item.client_id)).toMatchObject({
      server_id: null,
      pushed: true,
      sync_state: 'error',
    });

    expect(await discardRejected(db, item.client_id)).toBe(false);

    expect(await getSet(db, item.client_id)).not.toBeNull();
    expect(await outboxEntry(db, item.client_id)).not.toBeNull();
  });
});

describe('mergeServerSets', () => {
  test('inserts sets from the server as synced, with the effective load', async () => {
    const item = payload({ exercise_id: PULL_UP.id, weight_kg: -20 });

    await mergeServerSets(db, [serverSet(item)], 'cursor-1');

    expect(await getSet(db, item.client_id)).toMatchObject({
      server_id: 100,
      pushed: true,
      load_type: 'bodyweight',
      effective_load_kg: 60,
      sync_state: 'synced',
    });
    expect(await getMeta(db, 'pull_cursor')).toBe('cursor-1');
  });

  test('the cursor is saved with the page, or not at all', async () => {
    await setMeta(db, 'pull_cursor', 'old');
    db.failNext('INSERT OR REPLACE INTO sets');

    await expect(mergeServerSets(db, [serverSet(payload())], 'new')).rejects.toThrow();

    expect(await getMeta(db, 'pull_cursor')).toBe('old');
  });

  test('a day read does not touch the cursor', async () => {
    await setMeta(db, 'pull_cursor', 'kept');

    await mergeServerSets(db, [serverSet(payload())]);

    expect(await getMeta(db, 'pull_cursor')).toBe('kept');
  });

  test('a pending set whose version reached the server becomes synced', async () => {
    const item = payload();
    await recordSet(db, item, BENCH);

    await mergeServerSets(db, [serverSet(item)]);

    expect((await getSet(db, item.client_id))?.sync_state).toBe('synced');
    expect(await nextBatch(db)).toEqual([]);
  });

  test('a newer pending change is kept and learns the server id', async () => {
    const item = payload();
    await recordSet(db, { ...item, weight_kg: 70, updated_at: at(5) }, BENCH);

    await mergeServerSets(db, [serverSet(item)]);

    expect(await getSet(db, item.client_id)).toMatchObject({
      server_id: 100,
      pushed: true,
      weight_kg: 70,
      sync_state: 'pending',
    });
    expect(await nextBatch(db)).toHaveLength(1);
  });

  test('a tombstone hides the set from the day', async () => {
    const item = payload();
    await mergeServerSets(db, [serverSet(item)]);

    await mergeServerSets(db, [serverSet(item, { updated_at: at(2), deleted_at: at(2) })]);

    expect(await daySets(db, ...DAY)).toEqual([]);
    expect((await getSet(db, item.client_id))?.deleted_at).toBe(at(2));
  });
});

describe('daySets', () => {
  test('only the day, oldest first, without deleted sets', async () => {
    const late = payload({ performed_at: at(30) });
    const early = payload({ performed_at: at(5) });
    const yesterday = payload({ performed_at: at(-120) });
    const deleted = payload({ performed_at: at(10), deleted_at: at(11), updated_at: at(11) });
    for (const item of [late, early, yesterday, deleted]) await recordSet(db, item, BENCH);

    const sets = await daySets(db, ...DAY);

    expect(sets.map((s) => s.client_id)).toEqual([early.client_id, late.client_id]);
  });
});

describe('catalog', () => {
  test('null before the first read, then the last list written', async () => {
    expect(await readCatalog(db)).toBeNull();
    const exercise = {
      id: 1,
      slug: 'barbell_bench_press',
      name: 'Supino',
      load_type: 'external' as const,
      is_active: true,
      muscles: [],
    };

    await writeCatalog(db, [exercise]);
    await writeCatalog(db, [exercise, { ...exercise, id: 2 }]);

    expect(await readCatalog(db)).toHaveLength(2);
  });
});

describe('concurrent writes (QA round 1, finding 1)', () => {
  test('a save, a pull page and a sync mark at the same time all succeed', async () => {
    const synced = payload();
    await recordSet(db, synced, BENCH);
    const [entry] = await nextBatch(db);
    const saved = payload();
    const pulled = payload();

    await Promise.all([
      recordSet(db, saved, BENCH),
      mergeServerSets(db, [serverSet(pulled)], 'c1'),
      db.transaction((tx) => markSynced(tx, [entry])),
      setMeta(db, 'owner_user_id', '1'),
    ]);

    expect((await getSet(db, synced.client_id))?.sync_state).toBe('synced');
    expect((await getSet(db, saved.client_id))?.sync_state).toBe('pending');
    expect((await getSet(db, pulled.client_id))?.sync_state).toBe('synced');
    expect(await getMeta(db, 'pull_cursor')).toBe('c1');
  });

  test('a statement queued during a transaction runs after it', async () => {
    const item = payload();
    const order: string[] = [];

    await Promise.all([
      db.transaction(async (tx) => {
        await tx.run("INSERT INTO meta (key, value) VALUES ('a', '1')");
        await new Promise<void>((r) => setImmediate(() => r()));
        order.push('transaction');
      }),
      recordSet(db, item, BENCH).then(() => order.push('save')),
    ]);

    expect(order).toEqual(['transaction', 'save']);
  });
});
