import type { SetChanges, SyncItemResult } from '@gymvol/api-client';

import type { OutboxEntry } from '../local/types';

/** What the API answered to a push, as the engine needs it. */
export type PushOutcome =
  | { kind: 'ok'; results: SyncItemResult[] }
  /** 422: the body of the error, with loc = ["body", "sets", index, field]. */
  | { kind: 'invalid'; body: unknown }
  /** 409 client_id_conflict: some item's client_id belongs to another user. */
  | { kind: 'conflict' }
  /** 401 after the renewal attempt: the session ended. */
  | { kind: 'unauthorized' }
  /** No usable answer: network, timeout, 5xx, a body that is not JSON. */
  | { kind: 'failed'; message: string };

export type PullOutcome =
  | { kind: 'ok'; page: SetChanges }
  | { kind: 'invalidCursor' }
  | { kind: 'unauthorized' }
  | { kind: 'failed'; message: string };

export type PushDecision =
  /** The server has these versions (applied or ignored). */
  | { kind: 'synced'; entries: OutboxEntry[] }
  /** These items were refused; the others go back to the queue and are sent at once (D1). */
  | { kind: 'rejected'; rejected: { entry: OutboxEntry; code: string }[] }
  /** Send the batch one item at a time, to find the conflicting one. */
  | { kind: 'bisect' }
  | { kind: 'stop' }
  | { kind: 'retry'; message: string };

export const CLIENT_ID_CONFLICT = 'client_id_conflict';

interface ValidationItem {
  loc?: unknown;
  type?: unknown;
}

/** The first error code of each refused item, by index in the batch. */
function refusedItems(body: unknown, size: number): Map<number, string> {
  const detail = (body as { detail?: unknown } | null)?.detail;
  const refused = new Map<number, string>();
  if (!Array.isArray(detail)) return refused;
  for (const item of detail as ValidationItem[]) {
    const loc = Array.isArray(item?.loc) ? item.loc : [];
    const index = loc[2];
    if (loc[0] !== 'body' || loc[1] !== 'sets' || typeof index !== 'number') continue;
    if (!Number.isInteger(index) || index < 0 || index >= size || refused.has(index)) continue;
    refused.set(index, typeof item.type === 'string' ? item.type : 'invalid');
  }
  return refused;
}

export function interpretPush(batch: OutboxEntry[], outcome: PushOutcome): PushDecision {
  switch (outcome.kind) {
    case 'ok': {
      const answered = new Set(outcome.results.map((r) => r.client_id));
      const entries = batch.filter((entry) => answered.has(entry.client_id));
      // An answer that covers nothing would loop forever: treat it as a failure.
      if (entries.length === 0) return { kind: 'retry', message: 'empty push answer' };
      return { kind: 'synced', entries };
    }
    case 'invalid': {
      const refused = refusedItems(outcome.body, batch.length);
      if (refused.size === 0) return { kind: 'retry', message: 'push refused without an item' };
      return {
        kind: 'rejected',
        rejected: [...refused].map(([index, code]) => ({ entry: batch[index], code })),
      };
    }
    case 'conflict':
      return batch.length > 1
        ? { kind: 'bisect' }
        : { kind: 'rejected', rejected: [{ entry: batch[0], code: CLIENT_ID_CONFLICT }] };
    case 'unauthorized':
      return { kind: 'stop' };
    case 'failed':
      return { kind: 'retry', message: outcome.message };
  }
}
