import { DatabaseSync } from 'node:sqlite';

import type { SqlDriver, SqlExecutor, SqlValue } from '../../../../apps/mobile/src/db/driver.ts';
import { createSerialQueue } from '../../../../apps/mobile/src/db/serial.ts';
import { runTransaction } from '../../../../apps/mobile/src/db/transaction.ts';

export interface FileDriver extends SqlDriver {
  close(): void;
}

/** The app's SqlDriver over a real file, with the same pragmas as openExpoDriver. */
export function openFile(path: string): FileDriver {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const direct: SqlExecutor = {
    exec: async (sql) => db.exec(sql),
    run: async (sql, params: SqlValue[] = []) => ({
      changes: Number(db.prepare(sql).run(...params).changes),
    }),
    all: async <T>(sql: string, params: SqlValue[] = []) =>
      db
        .prepare(sql)
        .all(...params)
        .map((row) => ({ ...row }) as T),
    first: async <T>(sql: string, params: SqlValue[] = []) => {
      const row = db.prepare(sql).get(...params);
      return row ? ({ ...row } as T) : null;
    },
  };
  const enqueue = createSerialQueue();
  return {
    exec: (sql) => enqueue(() => direct.exec(sql)),
    run: (sql, params) => enqueue(() => direct.run(sql, params)),
    all: <T>(sql: string, params?: SqlValue[]) => enqueue(() => direct.all<T>(sql, params)),
    first: <T>(sql: string, params?: SqlValue[]) => enqueue(() => direct.first<T>(sql, params)),
    transaction: (task) =>
      enqueue(() =>
        runTransaction(
          {
            begin: async () => db.exec('BEGIN'),
            commit: async () => db.exec('COMMIT'),
            rollback: async () => db.exec('ROLLBACK'),
          },
          () => task(direct),
        ),
      ),
    close: () => db.close(),
  };
}
