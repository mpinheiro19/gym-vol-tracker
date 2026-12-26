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

/** The device holds another user's sets: they cannot be changed (D7 of slice 007). */
export const FOREIGN_DATA_TEXT =
  'Este aparelho tem séries de outro usuário. Elas não serão enviadas nem misturadas. ' +
  'Para registrar com esta conta, limpe os dados do app.';

/**
 * Warning before "Sair" when sets are still on the device only (D6), or null. Refused sets are
 * counted apart: they leave the queue and are never sent (QA round 1, finding 3).
 */
export function signOutWarning({ pending, errors }: PendingSummary): string | null {
  const parts: string[] = [];
  if (pending === 1) {
    parts.push('1 série ainda não foi enviada. Ela será enviada quando você entrar de novo.');
  } else if (pending > 1) {
    parts.push(
      `${pending} séries ainda não foram enviadas. Elas serão enviadas quando você entrar de novo.`,
    );
  }
  if (errors === 1) {
    parts.push('1 série foi recusada pela API e continua só no aparelho.');
  } else if (errors > 1) {
    parts.push(`${errors} séries foram recusadas pela API e continuam só no aparelho.`);
  }
  return parts.length ? parts.join(' ') : null;
}
