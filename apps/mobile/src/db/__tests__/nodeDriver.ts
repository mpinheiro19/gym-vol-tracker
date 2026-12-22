import { DatabaseSync } from 'node:sqlite';

import type { SqlDriver, SqlExecutor, SqlValue } from '../driver';
import { createSerialQueue } from '../serial';
import { runTransaction } from '../transaction';

/** In-memory SQLite for the tests, behind the same interface as expo-sqlite. */
export interface TestDriver extends SqlDriver {
  /** Make the next statement whose SQL contains `fragment` throw (to test rollbacks). */
  failNext(fragment: string): void;
  close(): void;
}

function plain<T>(row: unknown): T {
  // node:sqlite returns null-prototype objects; Jest's toEqual compares prototypes.
  return { ...(row as object) } as T;
}

export function createTestDriver(): TestDriver {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  let failing: string | null = null;
  // Same semantics as the expo driver: statements and transactions share one queue.
  const enqueue = createSerialQueue();

  function check(sql: string) {
    if (failing && sql.includes(failing)) {
      failing = null;
      throw new Error(`forced failure: ${sql}`);
    }
  }

  const exec: SqlExecutor = {
    exec: async (sql) => {
      check(sql);
      db.exec(sql);
    },
    run: async (sql, params: SqlValue[] = []) => {
      check(sql);
      const result = db.prepare(sql).run(...params);
      return { changes: Number(result.changes) };
    },
    all: async <T>(sql: string, params: SqlValue[] = []) => {
      check(sql);
      return db
        .prepare(sql)
        .all(...params)
        .map((row) => plain<T>(row));
    },
    first: async <T>(sql: string, params: SqlValue[] = []) => {
      check(sql);
      const row = db.prepare(sql).get(...params);
      return row === undefined ? null : plain<T>(row);
    },
  };

  return {
    exec: (sql) => enqueue(() => exec.exec(sql)),
    run: (sql, params) => enqueue(() => exec.run(sql, params)),
    all: <T>(sql: string, params?: SqlValue[]) => enqueue(() => exec.all<T>(sql, params)),
    first: <T>(sql: string, params?: SqlValue[]) => enqueue(() => exec.first<T>(sql, params)),
    transaction<T>(task: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      // BEGIN, COMMIT and ROLLBACK go through check(), so failNext('ROLLBACK') works.
      const statement = (sql: string) => async () => {
        check(sql);
        db.exec(sql);
      };
      return enqueue(() =>
        runTransaction(
          {
            begin: statement('BEGIN'),
            commit: statement('COMMIT'),
            rollback: statement('ROLLBACK'),
          },
          () => task(exec),
        ),
      );
    },
    failNext(fragment) {
      failing = fragment;
    },
    close: () => db.close(),
  };
}
