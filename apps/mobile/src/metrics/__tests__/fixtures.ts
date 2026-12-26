import type { Trend, WeekMetrics } from '@gymvol/api-client';

export const NO_TREND: Trend = {
  status: 'insufficient_data',
  change_percent: null,
  previous_average: null,
  recent_average: null,
  no_recent_sets: false,
};

export function regressing(fields: Partial<Trend> = {}): Trend {
  return {
    status: 'regressing',
    change_percent: -25,
    previous_average: 12,
    recent_average: 9,
    no_recent_sets: false,
    ...fields,
  };
}

/** An answer of GET /metrics/week whose chest has `sets` sets in the current week. */
export function weekMetrics(sets = 3): WeekMetrics {
  return {
    timezone: 'America/Sao_Paulo',
    current_week: { start: '2026-12-21', end: '2026-12-27', is_deload: false },
    previous_week: { start: '2026-12-14', end: '2026-12-20', is_deload: false },
    muscles: [
      {
        slug: 'chest',
        name: 'Peito',
        current: { sets, tonnage_kg: sets * 600 },
        previous: { sets: 0, tonnage_kg: 0 },
        trend: NO_TREND,
      },
    ],
    exercises: [],
    attention: { muscles: [], exercises: [] },
  };
}
