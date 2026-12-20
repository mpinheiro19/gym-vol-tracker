import type { PendingSummary } from '../local/sets';

/** Text of the indicator in "Hoje" (US-3.3). */
export function summaryText({ pending, errors }: PendingSummary): string {
  const parts: string[] = [];
  if (pending === 0 && errors === 0) return 'Tudo sincronizado';
  if (pending === 1) parts.push('1 pendente');
  else if (pending > 1) parts.push(`${pending} pendentes`);
  if (errors > 0) parts.push(`${errors} com erro`);
  return parts.join(' · ');
}
