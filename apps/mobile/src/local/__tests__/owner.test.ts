import { createTestDriver, type TestDriver } from '../../db/__tests__/nodeDriver';
import { migrate } from '../../db/migrations';
import { getMeta, setMeta } from '../meta';
import { markRejected, nextBatch } from '../outbox';
import { claimDevice, ForeignDataError, ownedDriver } from '../owner';
import { deleteSet, discardRejected, editSet, getSet, mergeServerSets, recordSet } from '../sets';
import { at, BENCH, payload, serverSet } from './fixtures';

let db: TestDriver;

beforeEach(async () => {
  db = createTestDriver();
  await migrate(db);
});
afterEach(() => db.close());

async function dump() {
  return {
    sets: await db.all('SELECT * FROM sets ORDER BY client_id'),
    outbox: await db.all('SELECT * FROM outbox ORDER BY seq'),
    meta: await db.all('SELECT * FROM meta ORDER BY key'),
  };
}

describe('claimDevice', () => {
  test('the first user becomes the owner', async () => {
    expect(await claimDevice(db, '1')).toBe('owner');
    expect(await getMeta(db, 'owner_user_id')).toBe('1');
  });

  test('the same user keeps the cursor', async () => {
    await claimDevice(db, '1');
    await setMeta(db, 'pull_cursor', 'c1');

    expect(await claimDevice(db, '1')).toBe('owner');
    expect(await getMeta(db, 'pull_cursor')).toBe('c1');
  });

  test('a device without sets goes to the new user, who downloads from the start', async () => {
    await claimDevice(db, '1');
    await setMeta(db, 'pull_cursor', 'c1');

    expect(await claimDevice(db, '2')).toBe('owner');
    expect(await getMeta(db, 'owner_user_id')).toBe('2');
    expect(await getMeta(db, 'pull_cursor')).toBeNull();
  });

  test('a device with sets of another user changes nothing', async () => {
    await claimDevice(db, '1');
    await setMeta(db, 'pull_cursor', 'c1');
    await recordSet(db, payload(), BENCH);
    const before = await dump();

    expect(await claimDevice(db, '2')).toBe('foreign');
    expect(await dump()).toEqual(before);
  });
});

describe('ownedDriver', () => {
  test('the owner writes as usual', async () => {
    await claimDevice(db, '1');
    const mine = ownedDriver(db, '1');
    const item = payload();

    await recordSet(mine, item, BENCH);
    await deleteSet(mine, item.client_id, new Date(at(1)));

    expect((await getSet(mine, item.client_id))?.deleted_at).toBe(at(1));
    expect(await nextBatch(mine)).toHaveLength(1);
  });

  test.each(['2', null])('user %s cannot change the sets of user 1', async (userId) => {
    await claimDevice(db, '1');
    const item = payload();
    const refused = payload();
    await recordSet(db, item, BENCH);
    await recordSet(db, refused, BENCH);
    const [, entry] = await nextBatch(db);
    await markRejected(db, entry, 'x');
    const before = await dump();
    const other = ownedDriver(db, userId);
    const edit = {
      exercise: BENCH,
      input: { weight_kg: 1, reps: 1, is_warmup: false, notes: null },
      performed_at: at(0),
    };

    const writes = [
      () => recordSet(other, payload(), BENCH),
      () => editSet(other, item.client_id, edit),
      () => deleteSet(other, item.client_id),
      () => discardRejected(other, refused.client_id),
      () => mergeServerSets(other, [serverSet(payload())]),
      () => mergeServerSets(other, [], 'c2'),
      () => other.run('DELETE FROM sets'),
      () => other.exec('DELETE FROM sets'),
    ];
    for (const write of writes) await expect(write()).rejects.toBeInstanceOf(ForeignDataError);

    expect(await dump()).toEqual(before);
    // Reading is still allowed: "Hoje" keeps showing the sets, with the warning.
    expect(await getSet(other, item.client_id)).not.toBeNull();
  });

  test('nobody signed in never matches a device without an owner', async () => {
    await expect(recordSet(ownedDriver(db, null), payload(), BENCH)).rejects.toBeInstanceOf(
      ForeignDataError,
    );
    expect(await db.all('SELECT * FROM sets')).toEqual([]);
  });

  test('a write asked for before the device changed hands is refused after it', async () => {
    await claimDevice(db, '1');
    const claim = claimDevice(db, '2');
    const late = mergeServerSets(ownedDriver(db, '1'), [serverSet(payload())], 'c1');

    expect(await claim).toBe('owner');
    await expect(late).rejects.toBeInstanceOf(ForeignDataError);
    expect(await getMeta(db, 'pull_cursor')).toBeNull();
  });
});
