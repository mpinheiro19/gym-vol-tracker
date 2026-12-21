import type { SetIn } from '@gymvol/api-client';

import type { ServerSet, SetExerciseCopy } from '../types';

export const BENCH: SetExerciseCopy = {
  id: 1,
  name: 'Supino reto com barra',
  load_type: 'external',
  is_active: true,
};
export const PULL_UP: SetExerciseCopy = {
  id: 2,
  name: 'Barra fixa',
  load_type: 'bodyweight',
  is_active: true,
};

export const T0 = Date.parse('2026-12-20T12:00:00.000Z');

export function at(minutes: number): string {
  return new Date(T0 + minutes * 60_000).toISOString();
}

let next = 0;
export function uuid(): string {
  next += 1;
  return `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`;
}

export function payload(fields: Partial<SetIn> = {}): SetIn {
  return {
    client_id: uuid(),
    exercise_id: BENCH.id,
    weight_kg: 60,
    reps: 10,
    is_warmup: false,
    notes: null,
    performed_at: at(0),
    updated_at: at(0),
    ...fields,
  };
}

/** The same set as GET /sets/changes would return it. */
export function serverSet(set: SetIn, fields: Partial<ServerSet> = {}, id = 100): ServerSet {
  const exercise = set.exercise_id === PULL_UP.id ? PULL_UP : BENCH;
  return {
    id,
    client_id: set.client_id,
    exercise,
    weight_kg: set.weight_kg,
    effective_load_kg: exercise.load_type === 'external' ? set.weight_kg : 80 + set.weight_kg,
    reps: set.reps,
    is_warmup: set.is_warmup ?? false,
    notes: set.notes ?? null,
    performed_at: set.performed_at,
    updated_at: set.updated_at,
    deleted_at: set.deleted_at ?? null,
    server_updated_at: at(30),
    ...fields,
  };
}
