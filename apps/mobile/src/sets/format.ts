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

type LoadFields = Pick<WorkoutSet, 'weight_kg' | 'effective_load_kg' | 'reps'> & {
  exercise: Pick<WorkoutSet['exercise'], 'load_type'>;
};

/**
 * "60 kg × 10" for external loads; "+10 kg × 8 · 90 kg efetivos" for body weight.
 * The effective load comes from the API; the app only formats it (ADR-0004).
 */
export function formatSetLoad(set: LoadFields): string {
  if (set.exercise.load_type === 'external') {
    return `${formatKg(set.weight_kg)} kg × ${set.reps}`;
  }
  return `${signed(set.weight_kg)} kg × ${set.reps} · ${formatKg(set.effective_load_kg)} kg efetivos`;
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
