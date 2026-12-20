/**
 * The smallest SQL interface the app needs (ADR-0010). Two implementations: expo-sqlite on the
 * device and node:sqlite in the Jest tests, so the real SQL runs in both.
 */

export type SqlValue = string | number | null;

export interface SqlExecutor {
  /** Several statements, no parameters (migrations). */
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<{ changes: number }>;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  first<T>(sql: string, params?: SqlValue[]): Promise<T | null>;
}

export interface SqlDriver extends SqlExecutor {
  /**
   * Runs `task` in an exclusive transaction: nothing else runs in the middle, and a throw rolls
   * everything back. Use only the `tx` given to the task inside it.
   */
  transaction<T>(task: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}
