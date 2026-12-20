import type { ApiClient, SetIn } from '@gymvol/api-client';

import { classifyError } from '../api/errors';
import type { PullOutcome, PushOutcome } from './pushResult';

export interface SyncApi {
  push(sets: SetIn[]): Promise<PushOutcome>;
  pull(since: string | null, limit?: number): Promise<PullOutcome>;
}

function failure(err: unknown): { kind: 'failed'; message: string } {
  return { kind: 'failed', message: classifyError(err) };
}

/** Adapter between the engine and the generated client (the session's, with the token). */
export function createSyncApi(client: ApiClient): SyncApi {
  return {
    async push(sets) {
      try {
        const { data, error, response } = await client.POST('/sets/sync', { body: { sets } });
        if (data) return { kind: 'ok', results: data.results };
        if (response.status === 422) return { kind: 'invalid', body: error };
        if (response.status === 409) return { kind: 'conflict' };
        if (response.status === 401) return { kind: 'unauthorized' };
        return { kind: 'failed', message: `HTTP ${response.status}` };
      } catch (err) {
        return failure(err);
      }
    },
    async pull(since, limit) {
      try {
        const { data, response } = await client.GET('/sets/changes', {
          params: { query: { ...(since ? { since } : {}), ...(limit ? { limit } : {}) } },
        });
        if (data) return { kind: 'ok', page: data };
        if (response.status === 422) return { kind: 'invalidCursor' };
        if (response.status === 401) return { kind: 'unauthorized' };
        return { kind: 'failed', message: `HTTP ${response.status}` };
      } catch (err) {
        return failure(err);
      }
    },
  };
}
