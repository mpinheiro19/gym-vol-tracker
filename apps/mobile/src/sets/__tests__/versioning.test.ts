import { nextVersionAt } from '../versioning';

const PREVIOUS = '2026-12-20T12:00:00.000Z';

test('a clock after the previous version gives now', () => {
  const now = new Date('2026-12-20T12:05:00.123Z');
  expect(nextVersionAt(PREVIOUS, now)).toBe('2026-12-20T12:05:00.123Z');
});

test.each(['2026-12-20T12:00:00.000Z', '2026-12-20T11:00:00.000Z'])(
  'a clock equal to or behind the previous version (%s) gives the previous + 1 ms',
  (now) => {
    expect(nextVersionAt(PREVIOUS, new Date(now))).toBe('2026-12-20T12:00:00.001Z');
  },
);

test('accepts any ISO offset and answers in UTC with milliseconds', () => {
  expect(nextVersionAt('2026-12-20T09:00:00-03:00', new Date(0))).toBe('2026-12-20T12:00:00.001Z');
});
