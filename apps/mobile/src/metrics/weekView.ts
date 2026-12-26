import type { ExerciseWeeks, MuscleWeeks, Trend, WeekMetrics } from '@gymvol/api-client';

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
  /** Marked by the user (RF-D6): the numbers are the same, but the trends leave it out. */
  deload: boolean;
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
      current: {
        title: `Semana de ${current}`,
        detail: null,
        deload: current_week.is_deload,
      },
      previous: {
        title: `Semana de ${previous}`,
        detail: null,
        deload: previous_week.is_deload,
      },
    };
  }
  return {
    current: {
      title: 'Esta semana',
      detail: `${current} · em andamento`,
      deload: current_week.is_deload,
    },
    previous: { title: 'Semana anterior', detail: previous, deload: previous_week.is_deload },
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

/** "+7,5%", "−10%", "0%". The API already cut it to one decimal place (ADR-0019). */
export function formatChange(percent: number): string {
  return `${percent > 0 ? '+' : ''}${formatKg(percent)}%`;
}

const TREND_LABELS: Record<Trend['status'], { symbol: string; label: string }> = {
  progressing: { symbol: '▲', label: 'Progredindo' },
  stable: { symbol: '●', label: 'Estável' },
  regressing: { symbol: '▼', label: 'Regredindo' },
  insufficient_data: { symbol: '', label: 'Dados insuficientes' },
};

/** "Progredindo +7,5%", "Dados insuficientes": the status is always in words, never only color. */
export function trendLabel({ status, change_percent }: Trend): string {
  const { label } = TREND_LABELS[status];
  return change_percent === null ? label : `${label} ${formatChange(change_percent)}`;
}

/** The label with its symbol, for the screen: "▲ Progredindo +7,5%". */
export function trendText(trend: Trend): string {
  return `${TREND_LABELS[trend.status].symbol} ${trendLabel(trend)}`.trim();
}

/** "de 12 para 9 séries por semana", "de 2.400 para 1.800 kg por semana". */
function averagesText(kind: 'muscle' | 'exercise', trend: Trend): string {
  const { previous_average: previous, recent_average: recent } = trend;
  if (previous === null || recent === null) return '';
  return kind === 'muscle'
    ? `de ${formatKg(previous)} para ${formatKg(recent)} séries por semana`
    : `de ${formatTonnage(previous).replace(' kg', '')} para ${formatTonnage(recent)} por semana`;
}

export type WeekRow =
  | { kind: 'section'; key: string; title: string }
  | { kind: 'alert'; key: string; title: string; details: string[] }
  | { kind: 'note'; key: string; text: string }
  | { kind: 'columns'; key: string }
  | { kind: 'muscle'; key: string; item: MuscleWeeks }
  | { kind: 'exercise'; key: string; item: ExerciseWeeks };

function alertRow(
  kind: 'muscle' | 'exercise',
  id: string | number,
  { name, trend }: { name: string; trend: Trend },
): WeekRow {
  const change = trend.change_percent === null ? '' : ` · ${formatChange(trend.change_percent)}`;
  const details = [averagesText(kind, trend)];
  // There may be sets in the current week (plan P5) and in deload weeks: neither counts.
  if (trend.no_recent_sets) {
    details.push('sem séries nas últimas 2 semanas completas fora de deload');
  }
  return { kind: 'alert', key: `alert-${kind}-${id}`, title: `${name}${change}`, details };
}

/**
 * Every row of the screen, top to bottom, with the position of the column titles, which stay
 * visible while the list scrolls. "Atenção" comes before them: it is not about "Esta semana"
 * (plan P3). The API sends the lists already filtered and sorted.
 */
export function weekRows(metrics: Pick<WeekMetrics, 'muscles' | 'exercises' | 'attention'>): {
  rows: WeekRow[];
  columnsIndex: number;
} {
  const { muscles, exercises, attention } = metrics;
  const alerts = [
    ...attention.muscles.map((item) => alertRow('muscle', item.slug, item)),
    ...attention.exercises.map((item) => alertRow('exercise', item.id, item)),
  ];
  if (alerts.length === 0) {
    // An exercise with a trend always has a muscle with one, so the muscles are enough.
    const noData = muscles.every((item) => item.trend.status === 'insufficient_data');
    const text = noData ? 'Ainda faltam dados para a tendência.' : 'Nada regredindo.';
    alerts.push({ kind: 'note', key: 'attention-empty', text });
  }
  const top: WeekRow[] = [{ kind: 'section', key: 'attention', title: 'Atenção' }, ...alerts];
  const rows: WeekRow[] = [
    ...top,
    { kind: 'columns', key: 'columns' },
    { kind: 'section', key: 'muscles', title: 'Músculos' },
    ...muscles.map((item): WeekRow => ({ kind: 'muscle', key: `muscle-${item.slug}`, item })),
    { kind: 'section', key: 'exercises', title: 'Exercícios' },
    ...exercises.map((item): WeekRow => ({ kind: 'exercise', key: `exercise-${item.id}`, item })),
  ];
  if (exercises.length === 0) {
    const text = 'Nenhuma série de trabalho nestas duas semanas.';
    rows.push({ kind: 'note', key: 'exercises-empty', text });
  }
  return { rows, columnsIndex: top.length };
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
