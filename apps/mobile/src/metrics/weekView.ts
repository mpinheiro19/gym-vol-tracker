import type { WeekMetrics } from '@gymvol/api-client';

import type { RequestFailure } from '../api/messages';
import type { PendingSummary } from '../local/sets';
import { formatClock, formatKg, formatShortDate } from '../sets/format';
import { summaryText } from '../sync/summary';

export type WeekViewState =
  | { kind: 'loading' }
  | { kind: 'error'; failure: RequestFailure }
  | { kind: 'ready'; metrics: WeekMetrics; updatedAt: number; refreshFailed: boolean };

export function weekViewState({
  data,
  updatedAt,
  isFetching,
  failure,
}: {
  data: WeekMetrics | undefined;
  updatedAt: number;
  isFetching: boolean;
  failure: RequestFailure | null;
}): WeekViewState {
  if (data) return { kind: 'ready', metrics: data, updatedAt, refreshFailed: failure !== null };
  if (failure && !isFetching) return { kind: 'error', failure };
  return { kind: 'loading' };
}

/** "21 a 27/12", or "28/12 a 03/01" across months. From the ISO text: no time zone involved. */
export function formatWeekRange(start: string, end: string): string {
  const [, startMonth, startDay] = start.split('-');
  const [, endMonth, endDay] = end.split('-');
  const from = startMonth === endMonth ? startDay : `${startDay}/${startMonth}`;
  return `${from} a ${endDay}/${endMonth}`;
}

export interface WeekTitle {
  title: string;
  detail: string | null;
}

/**
 * Column titles. The numbers on screen may be a copy from a week that is over: then only the
 * dates are shown, never "Esta semana" (D5).
 */
export function weekTitles(
  { current_week, previous_week }: Pick<WeekMetrics, 'current_week' | 'previous_week'>,
  todayIso: string,
): { current: WeekTitle; previous: WeekTitle } {
  const current = formatWeekRange(current_week.start, current_week.end);
  const previous = formatWeekRange(previous_week.start, previous_week.end);
  if (todayIso < current_week.start || todayIso > current_week.end) {
    return {
      current: { title: `Semana de ${current}`, detail: null },
      previous: { title: `Semana de ${previous}`, detail: null },
    };
  }
  return {
    current: { title: 'Esta semana', detail: `${current} · em andamento` },
    previous: { title: 'Semana anterior', detail: previous },
  };
}

/** "7,5 séries", "1 série", "0 séries". */
export function formatSets(sets: number): string {
  return `${formatKg(sets)} ${sets === 1 ? 'série' : 'séries'}`;
}

/** "1.800 kg": whole kilograms, rounded only for display (ADR-0004). */
export function formatTonnage(kg: number): string {
  // No Intl: its support on the device depends on the JavaScript engine.
  return `${String(Math.round(kg)).replace(/\B(?=(\d{3})+$)/g, '.')} kg`;
}

/** "Atualizado em 22/12 às 19:05", on the device clock. */
export function formatUpdatedAt(updatedAt: number, refreshFailed: boolean): string {
  const date = new Date(updatedAt);
  const text = `Atualizado em ${formatShortDate(date)} às ${formatClock(date)}`;
  return refreshFailed ? `Não foi possível atualizar. ${text}` : text;
}

/** Warning while the server does not have every change of this device, or null (D5). */
export function pendingNotice(summary: PendingSummary): string | null {
  if (summary.pending === 0 && summary.errors === 0) return null;
  return `${summaryText(summary)}. Os números ainda não refletem as mudanças deste aparelho.`;
}
