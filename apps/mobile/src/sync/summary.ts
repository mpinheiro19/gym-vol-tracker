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

/** Warning before "Sair" when sets are still on the device only (D6), or null. */
export function signOutWarning({ pending, errors }: PendingSummary): string | null {
  const count = pending + errors;
  if (count === 0) return null;
  const sets =
    count === 1
      ? '1 série ainda não foi enviada. Ela será enviada'
      : `${count} séries ainda não foram enviadas. Elas serão enviadas`;
  return `${sets} quando você entrar de novo.`;
}
