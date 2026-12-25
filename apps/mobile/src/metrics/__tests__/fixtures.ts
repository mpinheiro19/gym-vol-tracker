import type { WeekMetrics } from '@gymvol/api-client';

/** An answer of GET /metrics/week whose chest has `sets` sets in the current week. */
export function weekMetrics(sets = 3): WeekMetrics {
  return {
    timezone: 'America/Sao_Paulo',
    current_week: { start: '2026-12-21', end: '2026-12-27' },
    previous_week: { start: '2026-12-14', end: '2026-12-20' },
    muscles: [
      {
        slug: 'chest',
        name: 'Peito',
        current: { sets, tonnage_kg: sets * 600 },
        previous: { sets: 0, tonnage_kg: 0 },
      },
    ],
    exercises: [],
  };
}
