/** Trend of ADR-0019 with exact integers. The same rules as backend/src/gymvol/metrics/trend.py. */

export const WINDOW_WEEKS = 4;
const MIN_WEEKS_WITH_SETS = 2;

export interface WeekValue {
  /** A whole number of units (see `scale` in classify): no decimal is ever added as a float. */
  value: number;
  hasSets: boolean;
}

export interface Trend {
  status: 'progressing' | 'stable' | 'regressing' | 'insufficient_data';
  change_percent: number | null;
  previous_average: number | null;
  recent_average: number | null;
  no_recent_sets: boolean;
}

export interface Classified {
  trend: Trend;
  /** Exact change as a fraction, to sort by it; null without one. */
  change: { num: bigint; den: bigint } | null;
}

const INSUFFICIENT_DATA: Classified = {
  trend: {
    status: 'insufficient_data',
    change_percent: null,
    previous_average: null,
    recent_average: null,
    no_recent_sets: false,
  },
  change: null,
};

const total = (weeks: WeekValue[]) => weeks.reduce((sum, week) => sum + week.value, 0);

/** `weeks`: newest first. `scale`: units per set or per kg. */
export function classify(weeks: WeekValue[], threshold: number, scale: number): Classified {
  if (weeks.filter((week) => week.hasSets).length < MIN_WEEKS_WITH_SETS) return INSUFFICIENT_DATA;
  const split = Math.floor((weeks.length + 1) / 2);
  const recentWeeks = weeks.slice(0, split);
  const previousWeeks = weeks.slice(split);
  const recentTotal = total(recentWeeks);
  const previousTotal = total(previousWeeks);
  if (recentTotal === 0 && previousTotal === 0) return INSUFFICIENT_DATA;

  // Both averages over the same denominator, so nothing is divided before comparing.
  const recent = BigInt(recentTotal) * BigInt(previousWeeks.length);
  const previous = BigInt(previousTotal) * BigInt(recentWeeks.length);
  const difference = recent - previous;
  const limit = BigInt(threshold) * previous;
  const status =
    difference * 100n >= limit
      ? 'progressing'
      : difference * 100n <= -limit
        ? 'regressing'
        : 'stable';
  return {
    trend: {
      status,
      // BigInt division cuts toward zero, like the backend.
      change_percent: previous === 0n ? null : Number((difference * 1000n) / previous) / 10,
      previous_average: previousTotal / (previousWeeks.length * scale),
      recent_average: recentTotal / (recentWeeks.length * scale),
      no_recent_sets: !recentWeeks.some((week) => week.hasSets),
    },
    change: previous === 0n ? null : { num: difference, den: previous },
  };
}
