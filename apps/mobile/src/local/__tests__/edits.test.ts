import { createTestDriver, type TestDriver } from '../../db/__tests__/nodeDriver';
import { migrate } from '../../db/migrations';
import { markRejected, markSynced, nextBatch, outboxEntry } from '../outbox';
import {
  daySets,
  deleteSet,
  discardRejected,
  editSet,
  exerciseHistory,
  getSet,
  lastSetForPrefill,
  mergeServerSets,
  recordSet,
  type SetEdit,
} from '../sets';
import { at, BENCH, payload, PULL_UP, serverSet } from './fixtures';

let db: TestDriver;
beforeEach(async () => {
  db = createTestDriver();
  await migrate(db);
});
afterEach(() => db.close());

const DAY = [new Date(at(-60)), new Date(at(24 * 60))] as const;
const NOW = new Date(at(10));

function edit(fields: Partial<SetEdit['input']> = {}, extra: Partial<SetEdit> = {}): SetEdit {
  return {
    exercise: BENCH,
    input: { weight_kg: 65, reps: 8, is_warmup: false, notes: 'boa', ...fields },
    performed_at: at(0),
    ...extra,
  };
}

async function synced(fields = {}) {
  const item = payload(fields);
  await mergeServerSets(db, [serverSet(item)]);
  return item;
}

describe('editSet', () => {
  test('a synced set becomes a pending new version, queued with the full payload', async () => {
    const item = await synced();

    const saved = await editSet(db, item.client_id, edit(), NOW);

    expect(saved).toMatchObject({ weight_kg: 65, reps: 8, notes: 'boa', updated_at: at(10) });
    expect(await getSet(db, item.client_id)).toMatchObject({
      weight_kg: 65,
      reps: 8,
      notes: 'boa',
      sync_state: 'pending',
      effective_load_kg: null,
      server_id: 100,
      pushed: true,
      updated_at: at(10),
    });
    const [entry] = await nextBatch(db);
    expect(entry.payload).toEqual({
      client_id: item.client_id,
      exercise_id: BENCH.id,
      weight_kg: 65,
      reps: 8,
      is_warmup: false,
      notes: 'boa',
      performed_at: at(0),
      updated_at: at(10),
    });
  });

  test('a failure in the outbox leaves the set as it was', async () => {
    const item = await synced();
    db.failNext('INSERT INTO outbox');

    await expect(editSet(db, item.client_id, edit(), NOW)).rejects.toThrow('forced failure');

    expect(await getSet(db, item.client_id)).toMatchObject({ weight_kg: 60, sync_state: 'synced' });
    expect(await nextBatch(db)).toEqual([]);
  });

  test('a pending set edited twice keeps one entry, in the same position, with the last version', async () => {
    const item = payload();
    await recordSet(db, item, BENCH);
    const other = payload();
    await recordSet(db, other, BENCH);
    const [before] = await nextBatch(db);

    await editSet(db, item.client_id, edit({ reps: 9 }), new Date(at(1)));
    await editSet(db, item.client_id, edit({ reps: 11 }), new Date(at(2)));

    const batch = await nextBatch(db);
    expect(batch.map((e) => e.client_id)).toEqual([item.client_id, other.client_id]);
    expect(batch[0]).toMatchObject({ seq: before.seq, updated_at: at(2) });
    expect(batch[0].payload.reps).toBe(11);
  });

  test('a refused set edited is pending again, without the refusal', async () => {
    const item = payload({ exercise_id: PULL_UP.id, weight_kg: -80 });
    await recordSet(db, item, PULL_UP);
    await markRejected(db, { client_id: item.client_id, updated_at: at(0) }, 'assistance');

    await editSet(db, item.client_id, edit({ weight_kg: -20 }, { exercise: PULL_UP }), NOW);

    expect(await getSet(db, item.client_id)).toMatchObject({
      sync_state: 'pending',
      error_code: null,
    });
    expect(await outboxEntry(db, item.client_id)).toMatchObject({
      rejected_code: null,
      attempts: 0,
    });
    expect(await nextBatch(db)).toHaveLength(1);
  });

  test('changing the exercise changes the copy and the payload', async () => {
    const item = await synced();

    await editSet(db, item.client_id, edit({ weight_kg: -20 }, { exercise: PULL_UP }), NOW);

    expect(await getSet(db, item.client_id)).toMatchObject({
      exercise_id: PULL_UP.id,
      exercise_name: PULL_UP.name,
      load_type: 'bodyweight',
    });
    expect((await nextBatch(db))[0].payload.exercise_id).toBe(PULL_UP.id);
  });

  test('a new date and time are stored in UTC', async () => {
    const item = await synced();

    await editSet(db, item.client_id, edit({}, { performed_at: '2026-12-19T19:00:00-03:00' }), NOW);

    expect((await getSet(db, item.client_id))?.performed_at).toBe('2026-12-19T22:00:00.000Z');
  });

  test('a set whose updated_at is ahead of the clock gets a newer version anyway', async () => {
    const item = await synced({ updated_at: at(60) });

    await editSet(db, item.client_id, edit(), NOW);

    expect((await getSet(db, item.client_id))?.updated_at).toBe(
      new Date(Date.parse(at(60)) + 1).toISOString(),
    );
  });

  test('an unknown or deleted set gives null and writes nothing', async () => {
    const item = await synced();
    await deleteSet(db, item.client_id, NOW);
    const queued = await nextBatch(db);

    expect(await editSet(db, 'unknown', edit(), NOW)).toBeNull();
    expect(await editSet(db, item.client_id, edit(), new Date(at(20)))).toBeNull();

    expect(await nextBatch(db)).toEqual(queued);
  });
});

describe('deleteSet', () => {
  test('a tombstone with the current values; the row stays, hidden everywhere', async () => {
    const item = await synced();

    expect(await deleteSet(db, item.client_id, NOW)).toBe(true);

    expect(await getSet(db, item.client_id)).toMatchObject({
      deleted_at: at(10),
      updated_at: at(10),
      sync_state: 'pending',
    });
    const [entry] = await nextBatch(db);
    expect(entry.payload).toMatchObject({
      weight_kg: 60,
      reps: 10,
      updated_at: at(10),
      deleted_at: at(10),
    });
    expect(await daySets(db, ...DAY)).toEqual([]);
    expect(await exerciseHistory(db, BENCH.id)).toEqual([]);
    expect(await lastSetForPrefill(db, BENCH.id)).toBeNull();
  });

  test('a pending set: its entry is replaced by the tombstone', async () => {
    const item = payload();
    await recordSet(db, item, BENCH);

    expect(await deleteSet(db, item.client_id, NOW)).toBe(true);

    const batch = await nextBatch(db);
    expect(batch).toHaveLength(1);
    expect(batch[0].payload.deleted_at).toBe(at(10));
  });

  test('a refused set: the tombstone leaves the refusal behind', async () => {
    const item = payload();
    await recordSet(db, item, BENCH);
    await markRejected(db, { client_id: item.client_id, updated_at: at(0) }, 'x');

    expect(await deleteSet(db, item.client_id, NOW)).toBe(true);

    expect(await nextBatch(db)).toHaveLength(1);
    expect((await getSet(db, item.client_id))?.sync_state).toBe('pending');
  });

  test('unknown or already deleted: false', async () => {
    const item = await synced();
    await deleteSet(db, item.client_id, NOW);

    expect(await deleteSet(db, item.client_id, NOW)).toBe(false);
    expect(await deleteSet(db, 'unknown', NOW)).toBe(false);
  });
});

describe('discardRejected after an edit (plan P3)', () => {
  test('refused with pushed = 0: removed', async () => {
    const item = payload();
    await recordSet(db, item, BENCH);
    await markRejected(db, { client_id: item.client_id, updated_at: at(0) }, 'x');

    expect(await discardRejected(db, item.client_id)).toBe(true);
  });

  test('refused, server_id still null but pushed = 1: false, nothing changes', async () => {
    const item = payload();
    await recordSet(db, item, BENCH);
    await markSynced(db, await nextBatch(db));
    await editSet(db, item.client_id, edit({ weight_kg: -5 }), NOW);
    await markRejected(db, { client_id: item.client_id, updated_at: at(10) }, 'negative');

    expect(await discardRejected(db, item.client_id)).toBe(false);
    expect(await getSet(db, item.client_id)).toMatchObject({ sync_state: 'error', pushed: true });
  });
});

describe('lastSetForPrefill (D2)', () => {
  test('the latest working set, even with a warm-up after it', async () => {
    const work = payload({ performed_at: at(1), weight_kg: 60 });
    const warmup = payload({ performed_at: at(5), weight_kg: 20, is_warmup: true });
    const older = payload({ performed_at: at(-1000), weight_kg: 50 });
    for (const item of [work, warmup, older]) await recordSet(db, item, BENCH);

    expect((await lastSetForPrefill(db, BENCH.id))?.client_id).toBe(work.client_id);
  });

  test('only warm-ups: the latest of them', async () => {
    const first = payload({ performed_at: at(1), is_warmup: true });
    const last = payload({ performed_at: at(2), is_warmup: true });
    for (const item of [first, last]) await recordSet(db, item, BENCH);

    expect((await lastSetForPrefill(db, BENCH.id))?.client_id).toBe(last.client_id);
  });

  test('deleted and refused sets are left out (plan P4)', async () => {
    const kept = payload({ performed_at: at(1) });
    const deleted = payload({ performed_at: at(2) });
    const refused = payload({ performed_at: at(3) });
    for (const item of [kept, deleted, refused]) await recordSet(db, item, BENCH);
    await deleteSet(db, deleted.client_id, NOW);
    await markRejected(db, { client_id: refused.client_id, updated_at: at(0) }, 'x');

    expect((await lastSetForPrefill(db, BENCH.id))?.client_id).toBe(kept.client_id);
  });

  test('a tie on performed_at: the one saved last', async () => {
    const a = payload({ performed_at: at(1) });
    const b = payload({ performed_at: at(1) });
    for (const item of [a, b]) await recordSet(db, item, BENCH);

    expect((await lastSetForPrefill(db, BENCH.id))?.client_id).toBe(b.client_id);
  });

  test('another exercise does not count', async () => {
    await recordSet(db, payload({ exercise_id: PULL_UP.id, weight_kg: 0 }), PULL_UP);

    expect(await lastSetForPrefill(db, BENCH.id)).toBeNull();
  });
});

describe('exerciseHistory (D6)', () => {
  test('newest first, without deleted ones, with pending and refused, only this exercise', async () => {
    const old = await synced({ performed_at: at(-2000) });
    const pending = payload({ performed_at: at(5) });
    const refused = payload({ performed_at: at(3) });
    const deleted = payload({ performed_at: at(4) });
    const other = payload({ exercise_id: PULL_UP.id, weight_kg: 0, performed_at: at(6) });
    for (const item of [pending, refused, deleted]) await recordSet(db, item, BENCH);
    await recordSet(db, other, PULL_UP);
    await markRejected(db, { client_id: refused.client_id, updated_at: at(0) }, 'x');
    await deleteSet(db, deleted.client_id, NOW);

    const history = await exerciseHistory(db, BENCH.id);

    expect(history.map((s) => s.client_id)).toEqual([
      pending.client_id,
      refused.client_id,
      old.client_id,
    ]);
    expect(history.map((s) => s.sync_state)).toEqual(['pending', 'error', 'synced']);
  });

  test('pages of 2 with a tie on the boundary: no row lost or repeated', async () => {
    const items = [at(1), at(2), at(2), at(2), at(3)].map((performed) =>
      payload({ performed_at: performed }),
    );
    for (const item of items) await recordSet(db, item, BENCH);

    const seen: string[] = [];
    let page = await exerciseHistory(db, BENCH.id, { limit: 2 });
    while (page.length > 0) {
      seen.push(...page.map((s) => s.client_id));
      const last = page[page.length - 1];
      page = await exerciseHistory(db, BENCH.id, {
        limit: 2,
        before: { performed_at: last.performed_at, client_id: last.client_id },
      });
    }

    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    const all = await exerciseHistory(db, BENCH.id);
    expect(seen).toEqual(all.map((s) => s.client_id));
  });
});
