import type { SetIn } from '@gymvol/api-client';

import type { SqlDriver, SqlExecutor, SqlValue } from '../db/driver';
import { nextVersionAt } from '../sets/versioning';
import type { SetFormInput } from '../sets/setForm';
import { mergeDecision } from '../sync/merge';
import { setMeta } from './meta';
import { normalizePayload, upsertOutbox } from './outbox';
import { isoUtc, type LocalSet, type ServerSet, type SetExerciseCopy } from './types';

interface SetRow extends Omit<LocalSet, 'exercise_is_active' | 'is_warmup' | 'pushed'> {
  exercise_is_active: number;
  is_warmup: number;
  pushed: number;
}

function fromRow(row: SetRow): LocalSet {
  return {
    ...row,
    exercise_is_active: row.exercise_is_active === 1,
    is_warmup: row.is_warmup === 1,
    pushed: row.pushed === 1,
  };
}

const COLUMNS = [
  'client_id',
  'server_id',
  'pushed',
  'exercise_id',
  'exercise_name',
  'load_type',
  'exercise_is_active',
  'weight_kg',
  'reps',
  'is_warmup',
  'notes',
  'performed_at',
  'updated_at',
  'deleted_at',
  'server_updated_at',
  'effective_load_kg',
  'sync_state',
  'error_code',
] as const;

async function writeSet(db: SqlExecutor, set: LocalSet): Promise<void> {
  const values: SqlValue[] = COLUMNS.map((column) => {
    const value = set[column];
    return typeof value === 'boolean' ? (value ? 1 : 0) : value;
  });
  await db.run(
    `INSERT OR REPLACE INTO sets (${COLUMNS.join(', ')})
     VALUES (${COLUMNS.map(() => '?').join(', ')})`,
    values,
  );
}

export async function getSet(db: SqlExecutor, clientId: string): Promise<LocalSet | null> {
  const row = await db.first<SetRow>('SELECT * FROM sets WHERE client_id = ?', [clientId]);
  return row ? fromRow(row) : null;
}

/**
 * Saves a new set on the device and queues it for the push, in one transaction: a set is never
 * stored without its outbox entry (ADR-0010). It is shown at once as "pending".
 */
export async function recordSet(
  driver: SqlDriver,
  payload: SetIn,
  exercise: SetExerciseCopy,
  now: Date = new Date(),
): Promise<LocalSet> {
  const version = normalizePayload(payload);
  const set: LocalSet = {
    client_id: version.client_id,
    server_id: null,
    pushed: false,
    exercise_id: exercise.id,
    exercise_name: exercise.name,
    load_type: exercise.load_type,
    exercise_is_active: exercise.is_active,
    weight_kg: version.weight_kg,
    reps: version.reps,
    is_warmup: version.is_warmup ?? false,
    notes: version.notes ?? null,
    performed_at: version.performed_at,
    updated_at: version.updated_at,
    deleted_at: version.deleted_at ?? null,
    server_updated_at: null,
    effective_load_kg: null,
    sync_state: 'pending',
    error_code: null,
  };
  await driver.transaction(async (tx) => {
    await writeSet(tx, set);
    await upsertOutbox(tx, version, now);
  });
  return set;
}

function payloadOf(set: LocalSet): SetIn {
  return {
    client_id: set.client_id,
    exercise_id: set.exercise_id,
    weight_kg: set.weight_kg,
    reps: set.reps,
    is_warmup: set.is_warmup,
    notes: set.notes,
    performed_at: set.performed_at,
    updated_at: set.updated_at,
    ...(set.deleted_at ? { deleted_at: set.deleted_at } : {}),
  };
}

/**
 * Writes a new version of an existing set and queues it, in one transaction (slice 005). The
 * outbox entry keeps its position and loses any refusal. The set shows as pending until the push;
 * server_id, pushed and server_updated_at are kept.
 */
async function saveVersion(
  driver: SqlDriver,
  clientId: string,
  now: Date,
  change: (set: LocalSet, updatedAt: string) => LocalSet,
): Promise<LocalSet | null> {
  return driver.transaction(async (tx) => {
    const current = await getSet(tx, clientId);
    if (!current || current.deleted_at !== null) return null;
    const next: LocalSet = {
      ...change(current, nextVersionAt(current.updated_at, now)),
      sync_state: 'pending',
      error_code: null,
      effective_load_kg: null,
    };
    await writeSet(tx, next);
    await upsertOutbox(tx, payloadOf(next), now);
    return next;
  });
}

export interface SetEdit {
  exercise: SetExerciseCopy;
  input: SetFormInput;
  /** ISO 8601. */
  performed_at: string;
}

/**
 * Edits a set (US-2.4, D3): same client_id, a newer updated_at. Returns the new version, or null
 * (nothing written) if the set does not exist or was deleted.
 */
export async function editSet(
  driver: SqlDriver,
  clientId: string,
  edit: SetEdit,
  now: Date = new Date(),
): Promise<LocalSet | null> {
  return saveVersion(driver, clientId, now, (set, updatedAt) => ({
    ...set,
    exercise_id: edit.exercise.id,
    exercise_name: edit.exercise.name,
    load_type: edit.exercise.load_type,
    exercise_is_active: edit.exercise.is_active,
    weight_kg: edit.input.weight_kg,
    reps: edit.input.reps,
    is_warmup: edit.input.is_warmup,
    notes: edit.input.notes,
    performed_at: isoUtc(edit.performed_at),
    updated_at: updatedAt,
  }));
}

/**
 * Deletes a set (US-2.4, D4): always a tombstone (deleted_at = updated_at), pending, refused or
 * synced. The row stays on the device with deleted_at, so a pull does not bring it back. Returns
 * false (nothing written) if the set does not exist or was already deleted.
 */
export async function deleteSet(
  driver: SqlDriver,
  clientId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const deleted = await saveVersion(driver, clientId, now, (set, updatedAt) => ({
    ...set,
    updated_at: updatedAt,
    deleted_at: updatedAt,
  }));
  return deleted !== null;
}

/** The set as the server has it, marked as synced. */
function fromServer(server: ServerSet): LocalSet {
  return {
    client_id: server.client_id,
    server_id: server.id,
    pushed: true,
    exercise_id: server.exercise.id,
    exercise_name: server.exercise.name,
    load_type: server.exercise.load_type,
    exercise_is_active: server.exercise.is_active,
    weight_kg: server.weight_kg,
    reps: server.reps,
    is_warmup: server.is_warmup,
    notes: server.notes ?? null,
    performed_at: new Date(server.performed_at).toISOString(),
    updated_at: new Date(server.updated_at).toISOString(),
    deleted_at: server.deleted_at ? new Date(server.deleted_at).toISOString() : null,
    server_updated_at: server.server_updated_at,
    effective_load_kg: server.effective_load_kg,
    sync_state: 'synced',
    error_code: null,
  };
}

/**
 * Applies sets read from the server (a pull page or GET /sets/day) with the rules of
 * mergeDecision. With a cursor (pull), the page and the cursor are saved together.
 */
export async function mergeServerSets(
  driver: SqlDriver,
  sets: ServerSet[],
  cursor?: string | null,
): Promise<void> {
  await driver.transaction(async (tx) => {
    for (const server of sets) {
      const local = await getSet(tx, server.client_id);
      const decision = mergeDecision(local, server);
      if (decision === 'keepLocal') {
        await tx.run('UPDATE sets SET server_id = ?, pushed = 1 WHERE client_id = ?', [
          server.id,
          server.client_id,
        ]);
        continue;
      }
      await writeSet(tx, fromServer(server));
      if (decision === 'replace') {
        await tx.run('DELETE FROM outbox WHERE client_id = ?', [server.client_id]);
      }
    }
    if (cursor !== undefined) await setMeta(tx, 'pull_cursor', cursor);
  });
}

/** Non-deleted sets with performed_at in [start, end), oldest first. */
export async function daySets(db: SqlExecutor, start: Date, end: Date): Promise<LocalSet[]> {
  const rows = await db.all<SetRow>(
    `SELECT * FROM sets WHERE deleted_at IS NULL AND performed_at >= ? AND performed_at < ?
     ORDER BY performed_at, rowid`,
    [start.toISOString(), end.toISOString()],
  );
  return rows.map(fromRow);
}

export interface PendingSummary {
  /** Queued and still to be sent. */
  pending: number;
  /** Refused by the API (D1). */
  errors: number;
}

export async function pendingSummary(db: SqlExecutor): Promise<PendingSummary> {
  const row = await db.first<{ pending: number | null; errors: number | null }>(
    `SELECT SUM(rejected_code IS NULL) AS pending, SUM(rejected_code IS NOT NULL) AS errors
     FROM outbox`,
  );
  return { pending: row?.pending ?? 0, errors: row?.errors ?? 0 };
}

/**
 * "Descartar" (D1 of slice 004): removes a refused set that no version of reached the server,
 * with its entry. Returns false (and changes nothing) for any other set: those are deleted with
 * a tombstone instead (slice 005, plan P3).
 */
export async function discardRejected(driver: SqlDriver, clientId: string): Promise<boolean> {
  return driver.transaction(async (tx) => {
    const set = await getSet(tx, clientId);
    if (!set || set.sync_state !== 'error' || set.server_id !== null || set.pushed) return false;
    await tx.run('DELETE FROM outbox WHERE client_id = ?', [clientId]);
    await tx.run('DELETE FROM sets WHERE client_id = ?', [clientId]);
    return true;
  });
}

export async function hasLocalData(db: SqlExecutor): Promise<boolean> {
  const row = await db.first<{ found: number }>(
    'SELECT EXISTS (SELECT 1 FROM sets) OR EXISTS (SELECT 1 FROM outbox) AS found',
  );
  return row?.found === 1;
}

/**
 * The set the "Registrar série" form is prefilled from (RF-B2, D2): the latest working set of the
 * exercise, any day; without one, the latest warm-up. Deleted and refused sets are left out
 * (plan P4); pending ones count.
 */
export async function lastSetForPrefill(
  db: SqlExecutor,
  exerciseId: number,
): Promise<LocalSet | null> {
  const row = await db.first<SetRow>(
    `SELECT * FROM sets
     WHERE exercise_id = ? AND deleted_at IS NULL AND sync_state <> 'error'
     ORDER BY is_warmup, performed_at DESC, rowid DESC LIMIT 1`,
    [exerciseId],
  );
  return row ? fromRow(row) : null;
}

export const HISTORY_PAGE = 50;

export interface HistoryCursor {
  performed_at: string;
  client_id: string;
}

/**
 * Sets of one exercise, newest first, without deleted ones; pending and refused sets included
 * (RF-B4, D6). Keyset pages: pass the last row loaded as `before` (plan P5).
 */
export async function exerciseHistory(
  db: SqlExecutor,
  exerciseId: number,
  options: { before?: HistoryCursor; limit?: number } = {},
): Promise<LocalSet[]> {
  const { before, limit = HISTORY_PAGE } = options;
  const after = before ? 'AND (performed_at, client_id) < (?, ?)' : '';
  const params: SqlValue[] = before
    ? [exerciseId, before.performed_at, before.client_id, limit]
    : [exerciseId, limit];
  const rows = await db.all<SetRow>(
    `SELECT * FROM sets WHERE exercise_id = ? AND deleted_at IS NULL ${after}
     ORDER BY performed_at DESC, client_id DESC LIMIT ?`,
    params,
  );
  return rows.map(fromRow);
}
