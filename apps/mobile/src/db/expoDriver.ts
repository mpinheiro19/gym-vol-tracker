import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import type { SqlDriver, SqlExecutor, SqlValue } from './driver';
import { createSerialQueue } from './serial';
import { runTransaction } from './transaction';

const DATABASE_NAME = 'gymvol.db';

function executor(db: SQLiteDatabase): SqlExecutor {
  return {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params: SqlValue[] = []) => {
      const result = await db.runAsync(sql, params);
      return { changes: result.changes };
    },
    all: (sql, params: SqlValue[] = []) => db.getAllAsync(sql, params),
    first: (sql, params: SqlValue[] = []) => db.getFirstAsync(sql, params),
  };
}

/**
 * One connection, and every statement and transaction of the app goes through one JS queue.
 * withExclusiveTransactionAsync would open a second connection per transaction, and a
 * concurrent write there fails at once with "database is locked" (QA round 1, finding 1).
 * With the queue nothing else runs while a transaction is open, so a plain transaction on the
 * same connection is exclusive.
 */
export async function openExpoDriver(): Promise<SqlDriver> {
  const db = await openDatabaseAsync(DATABASE_NAME);
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const enqueue = createSerialQueue();
  const direct = executor(db);
  return {
    exec: (sql) => enqueue(() => direct.exec(sql)),
    run: (sql, params) => enqueue(() => direct.run(sql, params)),
    all: (sql, params) => enqueue(() => direct.all(sql, params)),
    first: (sql, params) => enqueue(() => direct.first(sql, params)),
    transaction: (task) =>
      enqueue(() =>
        runTransaction(
          {
            begin: () => db.execAsync('BEGIN'),
            commit: () => db.execAsync('COMMIT'),
            rollback: () => db.execAsync('ROLLBACK'),
          },
          () => task(direct),
        ),
      ),
  };
}
