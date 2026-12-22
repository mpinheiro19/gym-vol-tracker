import type { SetIn } from '@gymvol/api-client';

import type { SqlExecutor } from '../db/driver';
import { isoUtc, type OutboxEntry } from './types';

export const MAX_BATCH = 100;

interface OutboxRow {
  seq: number;
  client_id: string;
  payload: string;
  updated_at: string;
  attempts: number;
  last_error: string | null;
  rejected_code: string | null;
}

function entry(row: OutboxRow): OutboxEntry {
  return { ...row, payload: JSON.parse(row.payload) as SetIn };
}

/** The version to push, as stored in the payload: dates normalized to ISO UTC. */
export function normalizePayload(payload: SetIn): SetIn {
  return {
    ...payload,
    performed_at: isoUtc(payload.performed_at),
    updated_at: isoUtc(payload.updated_at),
    ...(payload.deleted_at ? { deleted_at: isoUtc(payload.deleted_at) } : {}),
  };
}

/**
 * Queues the latest version of a set. One entry per set (plan P6): a newer version replaces
 * the payload of an existing entry in the same position and clears its refusal and attempts.
 * Also the entry point of edits and deletes (slice 005).
 */
export async function upsertOutbox(
  db: SqlExecutor,
  payload: SetIn,
  now: Date = new Date(),
): Promise<void> {
  const version = normalizePayload(payload);
  await db.run(
    `INSERT INTO outbox (client_id, payload, updated_at, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (client_id) DO UPDATE SET payload = excluded.payload,
       updated_at = excluded.updated_at, attempts = 0, last_error = NULL, rejected_code = NULL`,
    [version.client_id, JSON.stringify(version), version.updated_at, now.toISOString()],
  );
}

/** The next entries to push, in order, without the refused ones (D1). */
export async function nextBatch(db: SqlExecutor, max = MAX_BATCH): Promise<OutboxEntry[]> {
  const rows = await db.all<OutboxRow>(
    'SELECT * FROM outbox WHERE rejected_code IS NULL ORDER BY seq LIMIT ?',
    [max],
  );
  return rows.map(entry);
}

export async function outboxEntry(db: SqlExecutor, clientId: string): Promise<OutboxEntry | null> {
  const row = await db.first<OutboxRow>('SELECT * FROM outbox WHERE client_id = ?', [clientId]);
  return row ? entry(row) : null;
}

type Sent = Pick<OutboxEntry, 'client_id' | 'updated_at'>;

/**
 * The server has these versions (applied or ignored). An entry leaves the queue only if it still
 * carries the version that was sent: a change made during the push stays queued (P6). Either
 * way the set is marked as pushed (slice 005, plan P3).
 */
export async function markSynced(db: SqlExecutor, sent: Sent[]): Promise<void> {
  for (const item of sent) {
    const removed = await db.run('DELETE FROM outbox WHERE client_id = ? AND updated_at = ?', [
      item.client_id,
      item.updated_at,
    ]);
    if (removed.changes > 0) {
      await db.run(
        "UPDATE sets SET sync_state = 'synced', error_code = NULL, pushed = 1 WHERE client_id = ?",
        [item.client_id],
      );
    } else {
      // A newer version is queued, but the one sent did reach the server (plan P3).
      await db.run('UPDATE sets SET pushed = 1 WHERE client_id = ?', [item.client_id]);
    }
  }
}

/** The API refused this version (422 or a client_id conflict): out of the batches (D1). */
export async function markRejected(db: SqlExecutor, item: Sent, code: string): Promise<void> {
  const marked = await db.run(
    'UPDATE outbox SET rejected_code = ? WHERE client_id = ? AND updated_at = ?',
    [code, item.client_id, item.updated_at],
  );
  if (marked.changes > 0) {
    await db.run("UPDATE sets SET sync_state = 'error', error_code = ? WHERE client_id = ?", [
      code,
      item.client_id,
    ]);
  }
}

/** A push that did not get an answer: the entries stay, with one more attempt. */
export async function recordFailure(
  db: SqlExecutor,
  seqs: number[],
  message: string,
): Promise<void> {
  if (seqs.length === 0) return;
  const marks = seqs.map(() => '?').join(', ');
  await db.run(
    `UPDATE outbox SET attempts = attempts + 1, last_error = ? WHERE seq IN (${marks})`,
    [message, ...seqs],
  );
}
