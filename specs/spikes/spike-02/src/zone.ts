/** Calendar days and time zones. Days are "YYYY-MM-DD"; instants are ms since the epoch. */

const DAY_MS = 86_400_000;

const formats = new Map<string, Intl.DateTimeFormat>();

function format(timezone: string): Intl.DateTimeFormat {
  let found = formats.get(timezone);
  if (!found) {
    found = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formats.set(timezone, found);
  }
  return found;
}

/** The wall clock of `instant` in the zone, written as if it were UTC. */
function wallClock(instant: number, timezone: string): number {
  const part: Record<string, number> = {};
  for (const { type, value } of format(timezone).formatToParts(instant)) part[type] = Number(value);
  return Date.UTC(part.year!, part.month! - 1, part.day!, part.hour!, part.minute!, part.second!);
}

function offset(instant: number, timezone: string): number {
  return wallClock(instant, timezone) - Math.floor(instant / 1000) * 1000;
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Monday of the ISO week of `day`. */
export function weekStart(day: string): string {
  return addDays(day, -((new Date(Date.parse(day)).getUTCDay() + 6) % 7));
}

export function localDay(instant: number, timezone: string): string {
  return new Date(wallClock(instant, timezone)).toISOString().slice(0, 10);
}

/**
 * Local midnight of `day`, with the rule of Python's zoneinfo (fold = 0): the first one if there
 * are two; if there is none (the clock skips it), the offset from before the change.
 */
export function midnight(day: string, timezone: string): number {
  const wall = Date.parse(day);
  const before = offset(wall - DAY_MS, timezone);
  if (offset(wall - before, timezone) === before) return wall - before;
  const after = offset(wall + DAY_MS, timezone);
  return offset(wall - after, timezone) === after ? wall - after : wall - before;
}

/** [Monday midnight, next Monday midnight): calendar days, never "+168 hours". */
export function weekBounds(start: string, timezone: string): [number, number] {
  return [midnight(start, timezone), midnight(addDays(start, 7), timezone)];
}
