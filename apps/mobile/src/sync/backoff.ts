const FIRST_DELAY_MS = 2_000;
const MAX_DELAY_MS = 5 * 60_000;

/** Wait before the next attempt after `failures` failed cycles in a row: 2 s, 4 s, 8 s… 5 min. */
export function nextDelay(failures: number): number {
  const exponent = Math.max(0, failures - 1);
  return Math.min(FIRST_DELAY_MS * 2 ** Math.min(exponent, 20), MAX_DELAY_MS);
}
