import { nextDelay } from '../backoff';

test('doubles from 2 s up to 5 min', () => {
  expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(nextDelay)).toEqual([
    2_000, 4_000, 8_000, 16_000, 32_000, 64_000, 128_000, 256_000, 300_000,
  ]);
  expect(nextDelay(1_000)).toBe(300_000);
  expect(nextDelay(0)).toBe(2_000);
});
