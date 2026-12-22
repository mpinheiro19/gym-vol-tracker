import {
  formatSets,
  formatTonnage,
  formatUpdatedAt,
  formatWeekRange,
  pendingNotice,
  weekTitles,
  weekViewState,
} from '../weekView';
import { weekMetrics } from './fixtures';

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
        current: { title: 'Esta semana', detail: '21 a 27/12 · em andamento' },
        previous: { title: 'Semana anterior', detail: '14 a 20/12' },
      });
    }
  });

  it('shows only the dates of a copy from another week', () => {
    for (const today of ['2026-12-20', '2026-12-28', '2027-01-05']) {
      expect(weekTitles(weekMetrics(), today)).toEqual({
        current: { title: 'Semana de 21 a 27/12', detail: null },
        previous: { title: 'Semana de 14 a 20/12', detail: null },
      });
    }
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
