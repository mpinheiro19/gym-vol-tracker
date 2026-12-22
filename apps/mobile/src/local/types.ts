import type { LoadType, SetIn, WorkoutSet } from '@gymvol/api-client';

export type SyncState = 'synced' | 'pending' | 'error';

/** A set as the device keeps it (table `sets`). Dates are ISO 8601 in UTC. */
export interface LocalSet {
  client_id: string;
  /** Server id; null until the set comes back in a pull or a day read. */
  server_id: number | null;
  /**
   * Some version of the set reached the server (a push applied or ignored, or a read from it).
   * "Descartar" only removes sets where this is false (slice 005, plan P3).
   */
  pushed: boolean;
  exercise_id: number;
  exercise_name: string;
  load_type: LoadType;
  exercise_is_active: boolean;
  weight_kg: number;
  reps: number;
  is_warmup: boolean;
  notes: string | null;
  performed_at: string;
  updated_at: string;
  deleted_at: string | null;
  server_updated_at: string | null;
  /** What the server computed at the last read; null while the set is pending (ADR-0004). */
  effective_load_kg: number | null;
  sync_state: SyncState;
  /** API error code when sync_state is "error" (D1). */
  error_code: string | null;
}

/** The exercise fields copied into the set, so "Hoje" works without the catalog. */
export interface SetExerciseCopy {
  id: number;
  name: string;
  load_type: LoadType;
  is_active: boolean;
}

export interface OutboxEntry {
  seq: number;
  client_id: string;
  payload: SetIn;
  /** The version this entry carries (payload.updated_at). */
  updated_at: string;
  attempts: number;
  last_error: string | null;
  rejected_code: string | null;
}

export type ServerSet = WorkoutSet;

/** Every stored date goes through this, so ISO strings compare in time order. */
export function isoUtc(value: string): string {
  return new Date(value).toISOString();
}
