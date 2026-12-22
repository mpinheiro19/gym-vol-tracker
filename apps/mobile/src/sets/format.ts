import type { WorkoutSet } from '@gymvol/api-client';

const MINUS = '\u2212';

/** 22.5 -> "22,5"; 60 -> "60"; -20 -> "−20". At most 2 decimals, no trailing zeros. */
export function formatKg(value: number): string {
  const rounded = Math.round(Math.abs(value) * 100) / 100;
  const text = String(rounded).replace('.', ',');
  return value < 0 && rounded !== 0 ? `${MINUS}${text}` : text;
}

function signed(value: number): string {
  return value > 0 ? `+${formatKg(value)}` : formatKg(value);
}

type LoadFields = Pick<WorkoutSet, 'weight_kg' | 'reps'> & {
  /** Null while the set is not synced: only the server computes it (ADR-0004, D2). */
  effective_load_kg: number | null;
  exercise: Pick<WorkoutSet['exercise'], 'load_type'>;
};

/**
 * "60 kg × 10" for external loads; "+10 kg × 8 · 90 kg efetivos" for body weight, and
 * "+10 kg × 8" while the effective load is not known yet.
 * The effective load comes from the API; the app only formats it (ADR-0004).
 */
export function formatSetLoad(set: LoadFields): string {
  const load = `${set.exercise.load_type === 'external' ? formatKg(set.weight_kg) : signed(set.weight_kg)} kg × ${set.reps}`;
  if (set.exercise.load_type === 'external' || set.effective_load_kg === null) return load;
  return `${load} · ${formatKg(set.effective_load_kg)} kg efetivos`;
}

/**
 * The load as logged, never the effective load: "60 kg × 10", "+10 kg × 8", "−20 kg × 6"
 * (slice 005, D7). Used where the cached effective load may be stale (history, prefill).
 */
export function formatLoggedLoad(set: Pick<LoadFields, 'weight_kg' | 'reps' | 'exercise'>): string {
  return formatSetLoad({ ...set, effective_load_kg: null });
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** "DD/MM" on the device clock. */
export function formatShortDate(date: Date): string {
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}`;
}

/** "DD/MM/AAAA" on the device clock. */
export function formatDate(date: Date): string {
  return `${formatShortDate(date)}/${date.getFullYear()}`;
}

/** "HH:MM" on the device clock. */
export function formatClock(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** "2026-12-20" -> "Hoje · 20/12". */
export function formatDayTitle(isoDate: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(isoDate);
  return match ? `Hoje · ${match[2]}/${match[1]}` : 'Hoje';
}

/** "YYYY-MM-DD" of `date` on the device clock. */
export function localIsoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * [local midnight, next local midnight) of the day of `now` on the device clock (plan P7).
 * Built from the calendar fields, so days of 23 or 25 hours are handled.
 */
export function localDayBounds(now: Date): [Date, Date] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return [start, end];
}
