/** Earliest performed_at the API takes (D7 of slice 004). */
export const PERFORMED_AT_MIN = new Date('2000-01-01T00:00:00.000Z');

/** Why the date and time of a set cannot be saved, or null (slice 005, D3). */
export function performedAtError(date: Date, now: Date): string | null {
  if (date.getTime() > now.getTime()) return 'A data e a hora não podem estar no futuro.';
  if (date.getTime() < PERFORMED_AT_MIN.getTime()) return 'Escolha uma data a partir de 2000.';
  return null;
}

/** `current` with the calendar day of `picked`, on the device clock. */
export function withDate(current: Date, picked: Date): Date {
  return new Date(
    picked.getFullYear(),
    picked.getMonth(),
    picked.getDate(),
    current.getHours(),
    current.getMinutes(),
    current.getSeconds(),
    current.getMilliseconds(),
  );
}

/** `current` with the hour and minute of `picked`, on the device clock. */
export function withTime(current: Date, picked: Date): Date {
  return new Date(
    current.getFullYear(),
    current.getMonth(),
    current.getDate(),
    picked.getHours(),
    picked.getMinutes(),
  );
}
