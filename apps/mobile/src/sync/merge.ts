import type { LocalSet, ServerSet } from '../local/types';

/**
 * What to do with a set from the server (pull or day read), given the device copy.
 * Last-write-wins on updated_at, as on the server (ADR-0006):
 * - insert: the device does not have it;
 * - replace: take the server version as synced, and drop any queued local version (the server
 *   already has it or something newer, so it would only be "ignored");
 * - keepLocal: the device has a newer change still to be pushed; only learn the server id.
 */
export type MergeDecision = 'insert' | 'replace' | 'keepLocal';

export function mergeDecision(local: LocalSet | null, server: ServerSet): MergeDecision {
  if (!local) return 'insert';
  if (local.sync_state === 'synced') return 'replace';
  return Date.parse(local.updated_at) > Date.parse(server.updated_at) ? 'keepLocal' : 'replace';
}
