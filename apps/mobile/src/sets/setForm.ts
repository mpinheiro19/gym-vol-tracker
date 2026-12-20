import type { LoadType } from '@gymvol/api-client';

/** What the user types in the "Registrar série" form. */
export interface SetFormValues {
  weight: string;
  reps: string;
  isWarmup: boolean;
  notes: string;
}

export const EMPTY_SET_FORM: SetFormValues = { weight: '', reps: '', isWarmup: false, notes: '' };

/** The fields of a set the user fills in; the screen adds client_id, exercise and times. */
export interface SetFormInput {
  weight_kg: number;
  reps: number;
  is_warmup: boolean;
  notes: string | null;
}

export type SetFormField = 'weight_kg' | 'reps' | 'notes';
export type SetFormErrors = Partial<Record<SetFormField, string>>;

export type ParsedSetForm =
  { ok: true; input: SetFormInput } | { ok: false; errors: SetFormErrors };

// Same bounds as the API (gymvol.sets.rules). "Assistance below the profile weight" is checked
// only by the API, which knows the current profile weight.
export const WEIGHT_MIN = -400;
export const WEIGHT_MAX = 1000;
export const REPS_MAX = 1000;
export const NOTES_MAX_LENGTH = 300;

const MINUS_SIGNS = /^[-\u2212]/;
const SIGNED_DECIMAL = /^([+\-\u2212])?(\d+)(?:[.,](\d+))?$/;
const INTEGER = /^\d+$/;

/** "22,5", "22.5", "-20", "−20" or "+10" -> number; anything else -> null. */
export function parseSignedDecimal(text: string): number | null {
  const match = SIGNED_DECIMAL.exec(text.trim());
  if (!match) return null;
  const [, sign, whole, fraction] = match;
  const value = Number(fraction ? `${whole}.${fraction}` : whole);
  return sign === '-' || sign === '\u2212' ? -value : value;
}

function decimalPlaces(text: string): number {
  return SIGNED_DECIMAL.exec(text.trim())?.[3]?.length ?? 0;
}

/** Flips the sign of what was typed: for keyboards without a minus key ("±" button). */
export function toggleSign(text: string): string {
  const trimmed = text.trim();
  if (MINUS_SIGNS.test(trimmed)) return trimmed.slice(1);
  if (trimmed.startsWith('+')) return `-${trimmed.slice(1)}`;
  return `-${trimmed}`;
}

/** Length as the API counts it (code points, not UTF-16 units). */
export function notesLength(text: string): number {
  return [...text.trim()].length;
}

export function parseSetForm(values: SetFormValues, loadType: LoadType): ParsedSetForm {
  const errors: SetFormErrors = {};

  const weight = parseSignedDecimal(values.weight);
  if (weight === null || decimalPlaces(values.weight) > 2) {
    errors.weight_kg =
      loadType === 'bodyweight'
        ? 'Informe a sobrecarga em kg (ex.: 10, 0 ou -20), com até 2 casas decimais.'
        : 'Informe a carga em kg (ex.: 22,5), com até 2 casas decimais.';
  } else if (loadType === 'external' && weight < 0) {
    errors.weight_kg = 'Carga não pode ser negativa neste exercício.';
  } else if (weight < WEIGHT_MIN || weight > WEIGHT_MAX) {
    errors.weight_kg = `Carga deve estar entre ${WEIGHT_MIN} e ${WEIGHT_MAX} kg.`;
  }

  const repsText = values.reps.trim();
  const reps = INTEGER.test(repsText) ? Number(repsText) : null;
  if (reps === null || reps < 1 || reps > REPS_MAX) {
    errors.reps = `Informe as repetições (inteiro de 1 a ${REPS_MAX}).`;
  }

  const notes = values.notes.trim();
  if (notesLength(notes) > NOTES_MAX_LENGTH) {
    errors.notes = `A nota pode ter até ${NOTES_MAX_LENGTH} caracteres.`;
  }

  if (Object.keys(errors).length > 0 || weight === null || reps === null) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    input: { weight_kg: weight, reps, is_warmup: values.isWarmup, notes: notes || null },
  };
}
