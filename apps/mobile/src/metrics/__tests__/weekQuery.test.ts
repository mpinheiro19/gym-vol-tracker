import { createApiClient, type WeekMetrics } from '@gymvol/api-client';
import { type QueryClient, QueryObserver, skipToken } from '@tanstack/react-query';

import { createTestDriver, type TestDriver } from '../../db/__tests__/nodeDriver';
import { migrate } from '../../db/migrations';
import { readWeekMetrics, writeWeekMetrics } from '../../local/weekMetrics';
import {
  createQueryClient,
  hydrateWeek,
  refreshWeek,
  weekFailure,
  weekKey,
  weekObserverOptions,
  type WeekSource,
} from '../weekQuery';
import { weekMetrics } from './fixtures';

type Answer = () => Promise<Response>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const ok =
  (sets: number): Answer =>
  async () =>
    json(weekMetrics(sets));
const offline: Answer = async () => {
  throw new TypeError('Network request failed');
};

let db: TestDriver;
let answers: Answer[];
let requests: Request[];
const opened: QueryClient[] = [];

/** The real API client over a scripted fetch. A new QueryClient is a reopened app. */
function open(userId: string | null = '1'): WeekSource {
  const queries = createQueryClient();
  opened.push(queries);
  const client = createApiClient('http://api.test', {
    fetch: async (request) => {
      requests.push(request);
      const answer = answers.shift();
      if (!answer) throw new Error('unexpected request');
      return answer();
    },
  });
  return { queries, db, client, userId };
}

function state({ queries, userId }: WeekSource) {
  const query = queries.getQueryState<WeekMetrics>(weekKey(userId));
  return {
    sets: query?.data?.muscles[0].current.sets,
    updatedAt: query?.dataUpdatedAt,
    failure: query?.error ? weekFailure(query.error) : null,
  };
}

beforeEach(async () => {
  db = createTestDriver();
  await migrate(db);
  answers = [];
  requests = [];
});
afterEach(() => {
  for (const queries of opened.splice(0)) queries.clear();
  db.close();
});

const OLD = new Date('2026-12-21T10:00:00.000Z');

test('an answer goes to memory and to the device', async () => {
  const source = open();
  answers = [ok(3)];

  await hydrateWeek(source);
  await refreshWeek(source);

  expect(new URL(requests[0].url).pathname).toBe('/metrics/week');
  expect(state(source)).toMatchObject({ sets: 3, failure: null });
  expect((await readWeekMetrics(db, '1'))?.metrics).toEqual(weekMetrics(3));
});

test('the observer of the screen follows the refreshes and never fetches', async () => {
  const source = open();
  const observer = new QueryObserver(source.queries, weekObserverOptions(source.userId));
  // Disabled for good: a real queryFn would fetch on its own, and none logs an error on every
  // render.
  expect(observer.options.queryFn).toBe(skipToken);
  const unsubscribe = observer.subscribe(() => undefined);
  answers = [ok(1), offline, ok(2)];
  expect(requests).toHaveLength(0);

  await refreshWeek(source);
  expect(observer.getCurrentResult().data).toEqual(weekMetrics(1));
  await refreshWeek(source);
  expect(observer.getCurrentResult()).toMatchObject({ data: weekMetrics(1), isError: true });
  await refreshWeek(source);
  expect(observer.getCurrentResult()).toMatchObject({ data: weekMetrics(2), error: null });
  expect(requests).toHaveLength(3);
  unsubscribe();
});

test('every refresh asks the API again', async () => {
  const source = open();
  answers = [ok(1), ok(2)];

  await refreshWeek(source);
  await refreshWeek(source);

  expect(requests).toHaveLength(2);
  expect(state(source).sets).toBe(2);
});

test('reopened offline: the device copy with its original date, and the failure', async () => {
  await writeWeekMetrics(db, '1', weekMetrics(3), OLD);
  const source = open();
  answers = [offline];

  await hydrateWeek(source);
  expect(state(source)).toEqual({ sets: 3, updatedAt: OLD.getTime(), failure: null });

  await refreshWeek(source);

  expect(state(source)).toEqual({
    sets: 3,
    updatedAt: OLD.getTime(),
    failure: { kind: 'network' },
  });
  expect((await readWeekMetrics(db, '1'))?.fetchedAt).toBe(OLD.getTime());

  answers = [ok(4)];
  await refreshWeek(source);
  expect(state(source)).toMatchObject({ sets: 4, failure: null });
});

test('a copy dated in the future (the device clock went back) is still refreshed', async () => {
  await writeWeekMetrics(db, '1', weekMetrics(3), new Date(Date.now() + 86_400_000));
  const source = open();
  answers = [ok(4)];

  await hydrateWeek(source);
  await refreshWeek(source);

  expect(state(source).sets).toBe(4);
});

test('without a copy: an error, and the next attempt works', async () => {
  const source = open();
  answers = [offline, async () => json({ detail: 'x' }, 500), ok(3)];

  await hydrateWeek(source);
  await refreshWeek(source);
  expect(state(source)).toMatchObject({ sets: undefined, failure: { kind: 'network' } });

  await refreshWeek(source);
  expect(state(source).failure).toMatchObject({ kind: 'status', status: 500 });

  await refreshWeek(source);
  expect(state(source)).toMatchObject({ sets: 3, failure: null });
});

test.each([false, true])(
  'a slower, older answer never replaces the newer one (copy on the device: %s)',
  async (withCopy) => {
    if (withCopy) await writeWeekMetrics(db, '1', weekMetrics(9), OLD);
    const source = open();
    let releaseFirst: (response: Response) => void = () => undefined;
    answers = [() => new Promise((resolve) => (releaseFirst = resolve)), ok(2)];

    await hydrateWeek(source);
    const first = refreshWeek(source);
    while (requests.length === 0) await new Promise<void>((r) => setImmediate(() => r()));
    await refreshWeek(source);
    releaseFirst(json(weekMetrics(1)));
    await first;
    await new Promise<void>((r) => setImmediate(() => r()));

    expect(requests).toHaveLength(2);
    expect(state(source)).toMatchObject({ sets: 2, failure: null });
    expect((await readWeekMetrics(db, '1'))?.metrics).toEqual(weekMetrics(2));
  },
);

test('the copy of a user is never shown to another', async () => {
  await writeWeekMetrics(db, '1', weekMetrics(3), OLD);
  const other = open('2');
  answers = [offline, ok(7)];

  await hydrateWeek(other);
  await refreshWeek(other);
  expect(state(other).sets).toBeUndefined();

  await refreshWeek(other);
  expect(state(other).sets).toBe(7);
  expect((await readWeekMetrics(db, '1'))?.metrics).toEqual(weekMetrics(3));
});

test('with an unknown user the API still works and the device copy is left alone', async () => {
  await writeWeekMetrics(db, '1', weekMetrics(3), OLD);
  const source = open(null);
  answers = [ok(5)];

  await hydrateWeek(source);
  expect(state(source).sets).toBeUndefined();
  await refreshWeek(source);

  expect(state(source).sets).toBe(5);
  expect(await db.all('SELECT user_id FROM week_metrics')).toEqual([{ user_id: '1' }]);
});

test('a failing write only costs the offline copy', async () => {
  const source = open();
  answers = [ok(3)];
  db.failNext('INSERT INTO week_metrics');

  await refreshWeek(source);

  expect(state(source)).toMatchObject({ sets: 3, failure: null });
  expect(await readWeekMetrics(db, '1')).toBeNull();
});
