import type { WeekMetrics } from '@gymvol/api-client';

import type { SqlExecutor } from '../db/driver';

export interface CachedWeekMetrics {
  metrics: WeekMetrics;
  /** When the API answered, in ms since the epoch (device clock). */
  fetchedAt: number;
}

/** The last week metrics this user got from the API on this device, or null (slice 006, D5). */
export async function readWeekMetrics(
  db: SqlExecutor,
  userId: string,
): Promise<CachedWeekMetrics | null> {
  const row = await db.first<{ metrics: string; fetched_at: string }>(
    'SELECT metrics, fetched_at FROM week_metrics WHERE user_id = ?',
    [userId],
  );
  if (!row) return null;
  try {
    const metrics = JSON.parse(row.metrics) as WeekMetrics | null;
    const fetchedAt = Date.parse(row.fetched_at);
    return metrics && !Number.isNaN(fetchedAt) ? { metrics, fetchedAt } : null;
  } catch {
    // Unreadable entry: the same as no data; the next answer replaces it.
    return null;
  }
}

export async function writeWeekMetrics(
  db: SqlExecutor,
  userId: string,
  metrics: WeekMetrics,
  now: Date = new Date(),
): Promise<void> {
  await db.run(
    `INSERT INTO week_metrics (user_id, metrics, fetched_at) VALUES (?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET metrics = excluded.metrics, fetched_at = excluded.fetched_at`,
    [userId, JSON.stringify(metrics), now.toISOString()],
  );
}
