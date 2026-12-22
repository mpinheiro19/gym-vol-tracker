import type { Exercise } from '@gymvol/api-client';

import type { LocalSet, SetExerciseCopy } from '../local/types';
import { formatKg, formatLoggedLoad, formatShortDate } from './format';
import { EMPTY_SET_FORM, type SetFormValues } from './setForm';

/** The exercise fields a set copies, from the catalog. */
export function exerciseCopy(exercise: Exercise): SetExerciseCopy {
  return {
    id: exercise.id,
    name: exercise.name,
    load_type: exercise.load_type,
    is_active: exercise.is_active,
  };
}

/** The exercise fields a set copies, from a set already on the device. */
export function exerciseCopyOf(set: LocalSet): SetExerciseCopy {
  return {
    id: set.exercise_id,
    name: set.exercise_name,
    load_type: set.load_type,
    is_active: set.exercise_is_active,
  };
}

/** Every field of the set, for the edit form (slice 005, D3). */
export function formFromSet(set: LocalSet): SetFormValues {
  return {
    weight: formatKg(set.weight_kg),
    reps: String(set.reps),
    isWarmup: set.is_warmup,
    notes: set.notes ?? '',
  };
}

/** "Repetir" (D1, alternative A): load, reps and warm-up of the row; the note starts empty. */
export function repeatForm(set: LocalSet): SetFormValues {
  return { ...formFromSet(set), notes: '' };
}

export interface Prefill {
  form: SetFormValues;
  /** "Última: 60 kg × 8 · 18/12", or null without a previous set. */
  source: string | null;
}

/**
 * The "Registrar série" form after choosing an exercise (RF-B2, D2): load and reps of `last`,
 * warm-up off and an empty note. The load is shown as logged (D7).
 */
export function prefillForm(last: LocalSet | null): Prefill {
  if (!last) return { form: EMPTY_SET_FORM, source: null };
  const load = formatLoggedLoad({
    weight_kg: last.weight_kg,
    reps: last.reps,
    exercise: { load_type: last.load_type },
  });
  return {
    form: { ...EMPTY_SET_FORM, weight: formatKg(last.weight_kg), reps: String(last.reps) },
    source: `Última: ${load} · ${formatShortDate(new Date(last.performed_at))}`,
  };
}

function sameForm(a: SetFormValues, b: SetFormValues): boolean {
  return (
    a.weight === b.weight && a.reps === b.reps && a.isWarmup === b.isWarmup && a.notes === b.notes
  );
}

/**
 * The form is still empty or as the last prefill left it: choosing another exercise may then
 * replace the values (D2, "only if the user has not edited the fields").
 */
export function isUntouched(form: SetFormValues, prefilled: SetFormValues | null): boolean {
  return sameForm(form, EMPTY_SET_FORM) || (prefilled !== null && sameForm(form, prefilled));
}

/** The edit form and exercise are the same as the stored set (plan P7: nothing to save). */
export function isUnchanged(
  set: LocalSet,
  exercise: SetExerciseCopy,
  input: { weight_kg: number; reps: number; is_warmup: boolean; notes: string | null },
  performedAt: string,
): boolean {
  return (
    exercise.id === set.exercise_id &&
    input.weight_kg === set.weight_kg &&
    input.reps === set.reps &&
    input.is_warmup === set.is_warmup &&
    (input.notes ?? null) === (set.notes ?? null) &&
    performedAt === set.performed_at
  );
}
