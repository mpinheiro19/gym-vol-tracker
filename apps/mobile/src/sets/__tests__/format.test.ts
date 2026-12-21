import {
  formatClock,
  formatDayTitle,
  formatDate,
  formatKg,
  formatLoggedLoad,
  formatShortDate,
  formatSetLoad,
  localDayBounds,
  localIsoDate,
} from '../format';

const set = (
  load_type: 'external' | 'bodyweight',
  weight_kg: number,
  effective: number | null,
  reps: number,
) => ({
  exercise: { load_type },
  weight_kg,
  effective_load_kg: effective,
  reps,
});

describe('formatKg', () => {
  it('uses a decimal comma and no trailing zeros', () => {
    expect(formatKg(22.5)).toBe('22,5');
    expect(formatKg(60)).toBe('60');
    expect(formatKg(12.25)).toBe('12,25');
    expect(formatKg(-20)).toBe('\u221220');
    expect(formatKg(0)).toBe('0');
  });
});

describe('formatSetLoad', () => {
  it('formats external loads', () => {
    expect(formatSetLoad(set('external', 60, 60, 10))).toBe('60 kg × 10');
    expect(formatSetLoad(set('external', 22.5, 22.5, 12))).toBe('22,5 kg × 12');
  });

  it('formats body weight with the effective load from the API', () => {
    expect(formatSetLoad(set('bodyweight', 10, 90, 8))).toBe('+10 kg × 8 · 90 kg efetivos');
    expect(formatSetLoad(set('bodyweight', 0, 80, 12))).toBe('0 kg × 12 · 80 kg efetivos');
    expect(formatSetLoad(set('bodyweight', -20, 60, 6))).toBe('\u221220 kg × 6 · 60 kg efetivos');
  });

  it('leaves the effective load out while the set is pending', () => {
    expect(formatSetLoad(set('bodyweight', -20, null, 6))).toBe('\u221220 kg × 6');
    expect(formatSetLoad(set('bodyweight', 10, null, 8))).toBe('+10 kg × 8');
    expect(formatSetLoad(set('external', 60, null, 10))).toBe('60 kg × 10');
  });
});

describe('formatClock', () => {
  it('pads hours and minutes', () => {
    expect(formatClock(new Date(2026, 11, 20, 9, 5))).toBe('09:05');
    expect(formatClock(new Date(2026, 11, 20, 23, 30))).toBe('23:30');
  });
});

describe('formatDayTitle', () => {
  it('shows day and month', () => {
    expect(formatDayTitle('2026-12-20')).toBe('Hoje · 20/12');
    expect(formatDayTitle('bad')).toBe('Hoje');
  });
});

describe('local day', () => {
  it('covers the device calendar day', () => {
    const now = new Date(2026, 11, 20, 23, 59);
    const [start, end] = localDayBounds(now);

    expect(start).toEqual(new Date(2026, 11, 20));
    expect(end).toEqual(new Date(2026, 11, 21));
    expect(localIsoDate(now)).toBe('2026-12-20');
    expect(localIsoDate(new Date(2027, 0, 1, 0, 0))).toBe('2027-01-01');
  });
});

describe('formatLoggedLoad and dates (slice 005)', () => {
  test('never shows the effective load', () => {
    expect(
      formatLoggedLoad({ exercise: { load_type: 'bodyweight' }, weight_kg: 10, reps: 8 }),
    ).toBe('+10 kg × 8');
    expect(formatLoggedLoad({ exercise: { load_type: 'external' }, weight_kg: 60, reps: 10 })).toBe(
      '60 kg × 10',
    );
  });

  test('formatShortDate and formatDate on the device clock', () => {
    expect(formatShortDate(new Date(2026, 11, 8, 23, 59))).toBe('08/12');
    expect(formatDate(new Date(2026, 0, 2))).toBe('02/01/2026');
  });
});
