import type { ApiClient, WeekMetrics } from '@gymvol/api-client';
import { QueryClient, queryOptions, skipToken } from '@tanstack/react-query';

import { classifyError } from '../api/errors';
import { failureFromResponse, type RequestFailure } from '../api/messages';
import type { SqlExecutor } from '../db/driver';
import { readWeekMetrics, writeWeekMetrics } from '../local/weekMetrics';

/** The API answered with an error status. */
class WeekRequestError extends Error {
  constructor(readonly failure: RequestFailure) {
    super('GET /metrics/week failed');
    this.name = 'WeekRequestError';
  }
}

export function weekFailure(error: unknown): RequestFailure {
  return error instanceof WeekRequestError ? error.failure : { kind: classifyError(error) };
}

/**
 * Server data only (ADR-0010). Nothing is fetched on its own: the screen asks, and the sync
 * engine already retries. `networkMode: 'always'` because React Native does not report the
 * network state to TanStack Query.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, networkMode: 'always' } },
  });
}

export const weekKey = (userId: string | null) => ['metrics', 'week', userId] as const;

/**
 * What the screen observes: it follows the query and never fetches, `refreshWeek` does.
 * `skipToken` disables it explicitly; leaving `queryFn` out logs an error on every render.
 */
export const weekObserverOptions = (userId: string | null) =>
  queryOptions<WeekMetrics>({ queryKey: weekKey(userId), queryFn: skipToken });

export interface WeekSource {
  queries: QueryClient;
  db: SqlExecutor;
  client: Pick<ApiClient, 'GET'>;
  /** Null when the token could not be read: the device copy is then neither read nor written. */
  userId: string | null;
}

/** Shows the device copy while nothing is in memory (D5). Await it before `refreshWeek`. */
export async function hydrateWeek({ queries, db, userId }: WeekSource): Promise<void> {
  const key = weekKey(userId);
  if (userId === null || queries.getQueryData(key) !== undefined) return;
  const cached = await readWeekMetrics(db, userId).catch(() => null);
  // An answer that arrived meanwhile wins over the copy.
  if (!cached || queries.getQueryData(key) !== undefined) return;
  queries.setQueryData<WeekMetrics>(key, cached.metrics, { updatedAt: cached.fetchedAt });
}

/** Asks the API again. Never rejects: a failure stays in the query state, next to the old data. */
export async function refreshWeek({ queries, db, client, userId }: WeekSource): Promise<void> {
  const queryKey = weekKey(userId);
  // A request in flight may have read the server before the last push: never join it.
  await queries.cancelQueries({ queryKey });
  // Fetches even if the device clock went back and the data look newer than now.
  await queries.invalidateQueries({ queryKey, refetchType: 'none' });
  await queries
    .query({
      queryKey,
      queryFn: async ({ signal }): Promise<WeekMetrics> => {
        const { data, response } = await client.GET('/metrics/week', { signal });
        if (!data) throw new WeekRequestError(failureFromResponse(response));
        if (userId !== null && !signal.aborted) {
          // A write error only costs the offline copy.
          await writeWeekMetrics(db, userId, data).catch(() => undefined);
        }
        return data;
      },
    })
    .catch(() => undefined);
}
