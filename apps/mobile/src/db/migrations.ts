import type { SqlDriver } from './driver';

export interface Migration {
  version: number;
  sql: string;
}

/**
 * Local schema, in order (ADR-0010). Never edit a published step: add a new one.
 * Dates are ISO 8601 text in UTC; weights are REAL (ADR-0016).
 */
export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
      -- Device copy of the user's sets: what "Hoje" reads, online or not.
      CREATE TABLE sets (
        client_id TEXT PRIMARY KEY,
        server_id INTEGER,
        exercise_id INTEGER NOT NULL,
        exercise_name TEXT NOT NULL,
        load_type TEXT NOT NULL CHECK (load_type IN ('external', 'bodyweight')),
        exercise_is_active INTEGER NOT NULL DEFAULT 1,
        weight_kg REAL NOT NULL,
        reps INTEGER NOT NULL,
        is_warmup INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        performed_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        server_updated_at TEXT,
        -- Cache of what the server computed; null while the set is not synced (ADR-0004).
        effective_load_kg REAL,
        sync_state TEXT NOT NULL CHECK (sync_state IN ('synced', 'pending', 'error')),
        error_code TEXT
      );
      CREATE INDEX ix_sets_performed_at ON sets (performed_at);

      -- Changes still to be pushed, in order (ADR-0006). One entry per set.
      CREATE TABLE outbox (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        client_id TEXT NOT NULL UNIQUE,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        -- Set when the API refused the item: it leaves the batches until it is discarded.
        rejected_code TEXT,
        created_at TEXT NOT NULL
      );

      -- Last GET /exercises, as one JSON document.
      CREATE TABLE catalog (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        exercises TEXT NOT NULL,
        fetched_at TEXT NOT NULL
      );

      CREATE TABLE meta (
        key TEXT PRIMARY KEY,
        value TEXT
      );
    `,
  },
  {
    version: 2,
    sql: `
      -- Some version of this set reached the server (push applied or ignored, or read from it).
      -- "Descartar" only removes sets that never did (slice 005, plan P3).
      ALTER TABLE sets ADD COLUMN pushed INTEGER NOT NULL DEFAULT 0;
      UPDATE sets SET pushed = 1 WHERE server_id IS NOT NULL OR sync_state = 'synced';
      -- Per-exercise history and the form prefill (slice 005).
      CREATE INDEX ix_sets_exercise_performed ON sets (exercise_id, performed_at);
    `,
  },
  {
    version: 3,
    sql: `
      -- Last GET /metrics/week per user, as one JSON document (slice 006, D5).
      CREATE TABLE week_metrics (
        user_id TEXT PRIMARY KEY,
        metrics TEXT NOT NULL,
        fetched_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 4,
    sql: `
      -- The answer of GET /metrics/week changed: trend and deload (slice 007).
      DELETE FROM week_metrics;
      -- The device may hold a mix of two users (slice 007, D8): download the history again.
      -- What is still queued, pending or refused, is only here and stays.
      DELETE FROM sets
        WHERE sync_state = 'synced' AND client_id NOT IN (SELECT client_id FROM outbox);
      DELETE FROM meta WHERE key = 'pull_cursor';
    `,
  },
];

/** Applies the steps newer than PRAGMA user_version, each in its own transaction. */
export async function migrate(driver: SqlDriver, migrations = MIGRATIONS): Promise<number> {
  const row = await driver.first<{ user_version: number }>('PRAGMA user_version');
  let current = row?.user_version ?? 0;
  for (const step of migrations) {
    if (step.version <= current) continue;
    await driver.transaction(async (tx) => {
      await tx.exec(step.sql);
      // PRAGMA takes no bound parameters; the version is a number from this file.
      await tx.exec(`PRAGMA user_version = ${Number(step.version)}`);
    });
    current = step.version;
  }
  return current;
}
