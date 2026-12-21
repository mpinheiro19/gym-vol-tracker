import type { Exercise } from '@gymvol/api-client';

import type { SqlExecutor } from '../db/driver';

/** The last catalog read from the API, or null if it was never read on this device. */
export async function readCatalog(db: SqlExecutor): Promise<Exercise[] | null> {
  const row = await db.first<{ exercises: string }>('SELECT exercises FROM catalog WHERE id = 1');
  return row ? (JSON.parse(row.exercises) as Exercise[]) : null;
}

/** Replaces the whole cached catalog (dozens of items; nothing queries it by SQL). */
export async function writeCatalog(
  db: SqlExecutor,
  exercises: Exercise[],
  now: Date = new Date(),
): Promise<void> {
  await db.run(
    `INSERT INTO catalog (id, exercises, fetched_at) VALUES (1, ?, ?)
     ON CONFLICT (id) DO UPDATE SET exercises = excluded.exercises, fetched_at = excluded.fetched_at`,
    [JSON.stringify(exercises), now.toISOString()],
  );
}
