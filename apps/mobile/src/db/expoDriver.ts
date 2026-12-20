import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import type { SqlDriver, SqlExecutor, SqlValue } from './driver';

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

export async function openExpoDriver(): Promise<SqlDriver> {
  const db = await openDatabaseAsync(DATABASE_NAME);
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  return {
    ...executor(db),
    async transaction(task) {
      let result: Awaited<ReturnType<typeof task>> | undefined;
      // Exclusive: no other query of the app can run between the statements of the task.
      await db.withExclusiveTransactionAsync(async (txn) => {
        result = await task(executor(txn));
      });
      return result as Awaited<ReturnType<typeof task>>;
    },
  };
}
