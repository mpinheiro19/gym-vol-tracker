import type { SqlDriver, SqlExecutor } from '../db/driver';
import { ownerVerdict } from '../sync/ownerCheck';
import { getMeta, setMeta } from './meta';
import { hasLocalData } from './sets';

/** The sets on the device belong to another user: nothing was written (ADR-0020). */
export class ForeignDataError extends Error {
  constructor() {
    super('The data on the device belong to another user');
    this.name = 'ForeignDataError';
  }
}

/**
 * Makes `userId` the owner of the device data, unless it holds sets of another user. A new owner
 * downloads the history from the start: the cursor of the previous one means nothing to them.
 */
export async function claimDevice(db: SqlDriver, userId: string): Promise<'owner' | 'foreign'> {
  return db.transaction(async (tx) => {
    const stored = await getMeta(tx, 'owner_user_id');
    const verdict = ownerVerdict(stored, userId, await hasLocalData(tx));
    if (verdict === 'foreign') return 'foreign';
    if (verdict === 'claim') {
      await setMeta(tx, 'owner_user_id', userId);
      await setMeta(tx, 'pull_cursor', null);
    }
    return 'owner';
  });
}

/**
 * The driver that writes sets for one user. Reads are the same; every write checks the owner of
 * the device in its own transaction and throws ForeignDataError if it is someone else, or if
 * nobody is signed in (`userId` null).
 */
export function ownedDriver(db: SqlDriver, userId: string | null): SqlDriver {
  function transaction<T>(task: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    return db.transaction(async (tx) => {
      if (userId === null || (await getMeta(tx, 'owner_user_id')) !== userId) {
        throw new ForeignDataError();
      }
      return task(tx);
    });
  }
  return {
    all: (sql, params) => db.all(sql, params),
    first: (sql, params) => db.first(sql, params),
    exec: (sql) => transaction((tx) => tx.exec(sql)),
    run: (sql, params) => transaction((tx) => tx.run(sql, params)),
    transaction,
  };
}
