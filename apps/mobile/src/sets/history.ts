import type { LocalSet } from '../local/types';
import { formatDate, formatShortDate, localDayBounds, localIsoDate } from './format';

export interface HistoryDay {
  /** "YYYY-MM-DD" on the device clock. */
  key: string;
  title: string;
  data: LocalSet[];
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** "Hoje · 21/12", "Ontem · 20/12" or "sex · 18/12/2026" (slice 005, plan P6). */
export function historyDayTitle(day: Date, now: Date): string {
  const [today] = localDayBounds(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const key = localIsoDate(day);
  if (key === localIsoDate(today)) return `Hoje · ${formatShortDate(day)}`;
  if (key === localIsoDate(yesterday)) return `Ontem · ${formatShortDate(day)}`;
  return `${WEEKDAYS[day.getDay()]} · ${formatDate(day)}`;
}

/**
 * Groups sets by day on the device clock (like "Hoje" offline, P7 of slice 004), keeping the
 * order received (newest first). Pass the days already shown as `into` to add the next page:
 * sets of the last open day join it.
 */
export function groupByDay(sets: LocalSet[], now: Date, into: HistoryDay[] = []): HistoryDay[] {
  const days = into.map((day) => ({ ...day, data: [...day.data] }));
  for (const set of sets) {
    const performed = new Date(set.performed_at);
    const key = localIsoDate(performed);
    const last = days[days.length - 1];
    if (last && last.key === key) {
      last.data.push(set);
    } else {
      days.push({ key, title: historyDayTitle(performed, now), data: [set] });
    }
  }
  return days;
}
