/**
 * updated_at of a new version of a set (edit or delete): now, or the previous version + 1 ms if
 * the clock is behind it. A new version never loses to the one it replaces in last-write-wins
 * (ADR-0006; slice 005 spec, main premise). ISO 8601 in UTC, with milliseconds.
 */
export function nextVersionAt(previous: string, now: Date): string {
  const after = Date.parse(previous) + 1;
  return new Date(Math.max(now.getTime(), after)).toISOString();
}
