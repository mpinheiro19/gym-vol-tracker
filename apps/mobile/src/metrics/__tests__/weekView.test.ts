import type { Trend } from '@gymvol/api-client';

import {
  formatChange,
  formatSets,
  formatTonnage,
  formatUpdatedAt,
  formatWeekRange,
  pendingNotice,
  trendLabel,
  trendText,
  weekRows,
  weekTitles,
  weekViewState,
} from '../weekView';
import { NO_TREND, regressing, weekMetrics } from './fixtures';

describe('weekViewState', () => {
  const base = { data: undefined, updatedAt: 0, isFetching: false, failure: null };
  const failure = { kind: 'network' } as const;

  it('loads until there is an answer or a failure', () => {
    expect(weekViewState(base)).toEqual({ kind: 'loading' });
    expect(weekViewState({ ...base, isFetching: true })).toEqual({ kind: 'loading' });
    expect(weekViewState({ ...base, isFetching: true, failure })).toEqual({ kind: 'loading' });
    expect(weekViewState({ ...base, failure })).toEqual({ kind: 'error', failure });
  });

  it('keeps the data on screen while fetching and after a failure', () => {
    const data = weekMetrics();
    const ready = { kind: 'ready', metrics: data, updatedAt: 5, refreshFailed: false };
    expect(weekViewState({ ...base, data, updatedAt: 5, isFetching: true })).toEqual(ready);
    expect(weekViewState({ ...base, data, updatedAt: 5, failure })).toEqual({
      ...ready,
      refreshFailed: true,
    });
  });
});

test('formatWeekRange', () => {
  expect(formatWeekRange('2026-12-21', '2026-12-27')).toBe('21 a 27/12');
  expect(formatWeekRange('2026-11-30', '2026-12-06')).toBe('30/11 a 06/12');
  expect(formatWeekRange('2026-12-28', '2027-01-03')).toBe('28/12 a 03/01');
});

describe('weekTitles', () => {
  it('names the weeks while today is in the current one', () => {
    for (const today of ['2026-12-21', '2026-12-24', '2026-12-27']) {
      expect(weekTitles(weekMetrics(), today)).toEqual({
        current: { title: 'Esta semana', detail: '21 a 27/12 · em andamento', deload: false },
        previous: { title: 'Semana anterior', detail: '14 a 20/12', deload: false },
      });
    }
  });

  it('shows only the dates of a copy from another week', () => {
    for (const today of ['2026-12-20', '2026-12-28', '2027-01-05']) {
      expect(weekTitles(weekMetrics(), today)).toEqual({
        current: { title: 'Semana de 21 a 27/12', detail: null, deload: false },
        previous: { title: 'Semana de 14 a 20/12', detail: null, deload: false },
      });
    }
  });
});

test('weekTitles marks the deload weeks, also in a copy from another week', () => {
  const metrics = weekMetrics();
  metrics.previous_week.is_deload = true;
  for (const today of ['2026-12-24', '2026-12-30']) {
    const { current, previous } = weekTitles(metrics, today);
    expect([current.deload, previous.deload]).toEqual([false, true]);
  }
});

test('formatChange', () => {
  expect([7.5, 5, 0, -10, -4.9, -100].map(formatChange)).toEqual([
    '+7,5%',
    '+5%',
    '0%',
    '\u221210%',
    '\u22124,9%',
    '\u2212100%',
  ]);
});

test('the trend is always in words, with the change when there is one', () => {
  const trend = (status: Trend['status'], change_percent: number | null): Trend => ({
    ...NO_TREND,
    status,
    change_percent,
  });
  expect(
    [
      trend('progressing', 7.5),
      trend('progressing', null),
      trend('stable', 0),
      trend('regressing', -10),
      NO_TREND,
    ].map(trendText),
  ).toEqual([
    '▲ Progredindo +7,5%',
    '▲ Progredindo',
    '● Estável 0%',
    '▼ Regredindo \u221210%',
    'Dados insuficientes',
  ]);
  // Read aloud, without the symbol.
  expect(trendLabel(trend('stable', 0))).toBe('Estável 0%');
});

describe('weekRows', () => {
  const exercise = {
    id: 1,
    name: 'Supino',
    current: { sets: 1, tonnage_kg: 600 },
    previous: { sets: 0, tonnage_kg: 0 },
    trend: NO_TREND,
  };

  it('puts the attention list first, as the API sorted it, then the columns and the rows', () => {
    const metrics = weekMetrics();
    metrics.muscles[0].trend = regressing();
    metrics.exercises = [exercise];
    metrics.attention = {
      muscles: [{ slug: 'chest', name: 'Peito', trend: regressing() }],
      exercises: [
        {
          id: 9,
          name: 'Remada',
          trend: regressing({
            change_percent: -100,
            previous_average: 2400,
            recent_average: 0,
            no_recent_sets: true,
          }),
        },
        {
          id: 1,
          name: 'Supino',
          trend: regressing({ previous_average: 2400, recent_average: 1800 }),
        },
      ],
    };

    const { rows, columnsIndex } = weekRows(metrics);

    expect(rows.map((row) => row.key)).toEqual([
      'attention',
      'alert-muscle-chest',
      'alert-exercise-9',
      'alert-exercise-1',
      'columns',
      'muscles',
      'muscle-chest',
      'exercises',
      'exercise-1',
    ]);
    expect(rows[columnsIndex].kind).toBe('columns');
    expect(rows.slice(1, 4)).toMatchObject([
      { title: 'Peito · \u221225%', details: ['de 12 para 9 séries por semana'] },
      {
        title: 'Remada · \u2212100%',
        details: [
          'de 2.400 para 0 kg por semana',
          'sem séries nas últimas 2 semanas completas fora de deload',
        ],
      },
      { title: 'Supino · \u221225%', details: ['de 2.400 para 1.800 kg por semana'] },
    ]);
  });

  it('says "no sets" only when the API does: sets without load also average zero', () => {
    const metrics = weekMetrics();
    const trend = regressing({ change_percent: -100, previous_average: 600, recent_average: 0 });
    metrics.attention.exercises = [{ id: 1, name: 'Supino', trend }];

    expect(weekRows(metrics).rows[1]).toMatchObject({
      details: ['de 600 para 0 kg por semana'],
    });
  });

  it('tells "nothing is regressing" apart from "not enough data"', () => {
    const metrics = weekMetrics();
    expect(weekRows(metrics).rows[1]).toMatchObject({
      kind: 'note',
      text: 'Ainda faltam dados para a tendência.',
    });

    // One muscle with a trend is enough.
    metrics.muscles.push({
      ...metrics.muscles[0],
      slug: 'biceps',
      trend: { ...NO_TREND, status: 'stable', change_percent: 0 },
    });
    const { rows, columnsIndex } = weekRows(metrics);
    expect(rows[1]).toMatchObject({ kind: 'note', text: 'Nada regredindo.' });
    expect(rows[columnsIndex].kind).toBe('columns');
    expect(rows.at(-1)).toMatchObject({
      kind: 'note',
      text: 'Nenhuma série de trabalho nestas duas semanas.',
    });
  });
});

test('formatSets', () => {
  expect([0, 0.5, 1, 1.5, 3, 7.5, 2.25].map(formatSets)).toEqual([
    '0 séries',
    '0,5 séries',
    '1 série',
    '1,5 séries',
    '3 séries',
    '7,5 séries',
    '2,25 séries',
  ]);
});

test('formatTonnage', () => {
  expect([0, 0.3, 720, 999.5, 1800, 12345.4, 1234567].map(formatTonnage)).toEqual([
    '0 kg',
    '0 kg',
    '720 kg',
    '1.000 kg',
    '1.800 kg',
    '12.345 kg',
    '1.234.567 kg',
  ]);
});

test('formatUpdatedAt uses the device clock', () => {
  const at = new Date(2026, 11, 22, 19, 5).getTime();
  expect(formatUpdatedAt(at, false)).toBe('Atualizado em 22/12 às 19:05');
  expect(formatUpdatedAt(at, true)).toBe(
    'Não foi possível atualizar. Atualizado em 22/12 às 19:05',
  );
});

test('pendingNotice', () => {
  expect(pendingNotice({ pending: 0, errors: 0 })).toBeNull();
  expect(pendingNotice({ pending: 1, errors: 0 })).toBe(
    '1 pendente. Os números ainda não refletem as mudanças deste aparelho.',
  );
  expect(pendingNotice({ pending: 2, errors: 1 })).toMatch(/^2 pendentes · 1 com erro\. /);
});
