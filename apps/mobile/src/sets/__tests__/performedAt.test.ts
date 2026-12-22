import { performedAtError, withDate, withTime } from '../performedAt';

const NOW = new Date(2026, 11, 21, 14, 5);

test('now and the past are accepted', () => {
  expect(performedAtError(NOW, NOW)).toBeNull();
  expect(performedAtError(new Date(2026, 11, 20, 19, 0), NOW)).toBeNull();
});

test('the future is refused', () => {
  expect(performedAtError(new Date(NOW.getTime() + 60_000), NOW)).toBe(
    'A data e a hora não podem estar no futuro.',
  );
});

test('2000-01-01T00:00Z is the earliest date', () => {
  const min = new Date('2000-01-01T00:00:00.000Z');
  expect(performedAtError(min, NOW)).toBeNull();
  expect(performedAtError(new Date(min.getTime() - 1), NOW)).toBe(
    'Escolha uma data a partir de 2000.',
  );
});

test('withDate keeps the time and withTime keeps the day, on the device clock', () => {
  const current = new Date(2026, 11, 21, 14, 5, 30);

  expect(withDate(current, new Date(2026, 11, 20, 0, 0))).toEqual(
    new Date(2026, 11, 20, 14, 5, 30),
  );
  expect(withTime(current, new Date(1970, 0, 1, 19, 0))).toEqual(new Date(2026, 11, 21, 19, 0));
});
