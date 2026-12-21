import type { LocalSet } from '../../local/types';
import { groupByDay, historyDayTitle } from '../history';

const NOW = new Date(2026, 11, 21, 14, 0);

function set(clientId: string, performed: Date): LocalSet {
  return {
    client_id: clientId,
    server_id: null,
    pushed: false,
    exercise_id: 1,
    exercise_name: 'Supino',
    load_type: 'external',
    exercise_is_active: true,
    weight_kg: 60,
    reps: 10,
    is_warmup: false,
    notes: null,
    performed_at: performed.toISOString(),
    updated_at: performed.toISOString(),
    deleted_at: null,
    server_updated_at: null,
    effective_load_kg: null,
    sync_state: 'synced',
    error_code: null,
  };
}

test('titles: today, yesterday and a weekday with the full date', () => {
  expect(historyDayTitle(new Date(2026, 11, 21, 8), NOW)).toBe('Hoje · 21/12');
  expect(historyDayTitle(new Date(2026, 11, 20, 23), NOW)).toBe('Ontem · 20/12');
  expect(historyDayTitle(new Date(2026, 11, 18, 9), NOW)).toBe('sex · 18/12/2026');
});

test('groups by local day, keeping the order received', () => {
  const sets = [
    set('a', new Date(2026, 11, 21, 0, 10)),
    set('b', new Date(2026, 11, 20, 23, 50)),
    set('c', new Date(2026, 11, 20, 19, 0)),
    set('d', new Date(2026, 11, 18, 9, 0)),
  ];

  const days = groupByDay(sets, NOW);

  expect(days.map((d) => [d.title, d.data.map((s) => s.client_id)])).toEqual([
    ['Hoje · 21/12', ['a']],
    ['Ontem · 20/12', ['b', 'c']],
    ['sex · 18/12/2026', ['d']],
  ]);
});

test('the next page joins the last open day without changing the days given', () => {
  const first = groupByDay([set('a', new Date(2026, 11, 20, 20, 0))], NOW);

  const days = groupByDay(
    [set('b', new Date(2026, 11, 20, 19, 0)), set('c', new Date(2026, 11, 19, 9, 0))],
    NOW,
    first,
  );

  expect(days.map((d) => d.data.map((s) => s.client_id))).toEqual([['a', 'b'], ['c']]);
  expect(first[0].data).toHaveLength(1);
});
