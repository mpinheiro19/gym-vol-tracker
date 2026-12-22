import type { LocalSet } from '../../local/types';
import { formFromSet, isUnchanged, isUntouched, prefillForm, repeatForm } from '../prefill';
import { EMPTY_SET_FORM } from '../setForm';

const PERFORMED = new Date(2026, 11, 18, 9, 30).toISOString();

function set(fields: Partial<LocalSet> = {}): LocalSet {
  return {
    client_id: 'a',
    server_id: 1,
    pushed: true,
    exercise_id: 1,
    exercise_name: 'Supino',
    load_type: 'external',
    exercise_is_active: true,
    weight_kg: 22.5,
    reps: 8,
    is_warmup: true,
    notes: 'leve',
    performed_at: PERFORMED,
    updated_at: PERFORMED,
    deleted_at: null,
    server_updated_at: null,
    effective_load_kg: 22.5,
    sync_state: 'synced',
    error_code: null,
    ...fields,
  };
}

describe('formFromSet', () => {
  test('every field, with a decimal comma', () => {
    expect(formFromSet(set())).toEqual({
      weight: '22,5',
      reps: '8',
      isWarmup: true,
      notes: 'leve',
    });
  });

  test('negative overload with the minus sign, and an empty note for null', () => {
    const form = formFromSet(set({ load_type: 'bodyweight', weight_kg: -20, notes: null }));
    expect(form).toMatchObject({ weight: '\u221220', notes: '' });
  });
});

test('repeatForm copies load, reps and warm-up, and leaves the note empty (D1)', () => {
  expect(repeatForm(set())).toEqual({ weight: '22,5', reps: '8', isWarmup: true, notes: '' });
});

describe('prefillForm (D2)', () => {
  test('load and reps of the set, warm-up off, and where they came from', () => {
    expect(prefillForm(set({ weight_kg: 60 }))).toEqual({
      form: { weight: '60', reps: '8', isWarmup: false, notes: '' },
      source: 'Última: 60 kg × 8 · 18/12',
    });
  });

  test('body weight: the load as logged, without the effective load (D7)', () => {
    const { source } = prefillForm(
      set({ load_type: 'bodyweight', weight_kg: -20, reps: 6, effective_load_kg: 60 }),
    );
    expect(source).toBe('Última: \u221220 kg × 6 · 18/12');
  });

  test('without a set: the empty form', () => {
    expect(prefillForm(null)).toEqual({ form: EMPTY_SET_FORM, source: null });
  });
});

test('isUntouched: empty or equal to the prefill, not after an edit', () => {
  const prefilled = { weight: '60', reps: '8', isWarmup: false, notes: '' };
  expect(isUntouched(EMPTY_SET_FORM, null)).toBe(true);
  expect(isUntouched(prefilled, prefilled)).toBe(true);
  expect(isUntouched({ ...prefilled, weight: '62,5' }, prefilled)).toBe(false);
  expect(isUntouched(prefilled, null)).toBe(false);
});

test('isUnchanged compares the exercise, the fields and the time (plan P7)', () => {
  const stored = set();
  const exercise = { id: 1, name: 'Supino', load_type: 'external' as const, is_active: true };
  const input = { weight_kg: 22.5, reps: 8, is_warmup: true, notes: 'leve' };

  expect(isUnchanged(stored, exercise, input, PERFORMED)).toBe(true);
  expect(isUnchanged(stored, exercise, { ...input, reps: 9 }, PERFORMED)).toBe(false);
  expect(isUnchanged(stored, { ...exercise, id: 2 }, input, PERFORMED)).toBe(false);
  expect(isUnchanged(stored, exercise, input, new Date(0).toISOString())).toBe(false);
});
