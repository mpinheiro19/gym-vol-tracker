import type { SetIn } from '@gymvol/api-client';

import { createTestDriver, type TestDriver } from '../../db/__tests__/nodeDriver';
import { migrate } from '../../db/migrations';
import { at, BENCH, payload } from '../../local/__tests__/fixtures';
import { getMeta, setMeta } from '../../local/meta';
import { mergeServerSets, pendingSummary, recordSet } from '../../local/sets';
import { readWeekMetrics } from '../../local/weekMetrics';
import { weekMetrics } from '../../metrics/__tests__/fixtures';
import { createQueryClient, refreshWeek } from '../../metrics/weekQuery';
import { FakeAuthApi, json, settle } from '../../session/__tests__/fakeAuthApi';
import { memoryStorage } from '../../session/__tests__/memoryStorage';
import { createSessionManager, type SessionManager } from '../../session/sessionManager';
import { createTokenStore } from '../../session/tokenStore';
import { createSessionSync, type SessionSync } from '../sessionSync';
import { FakeServer } from './fakeServer';

/**
 * Two users, one device: the real session manager, API client, sync engine and SQL, wired as in
 * SyncProvider, over an API with one account per user.
 */

let db: TestDriver;
let api: FakeAuthApi;
let accounts: Map<string, FakeServer>;
let manager: SessionManager;
let sync: SessionSync | null;

function account(userId: string): FakeServer {
  let server = accounts.get(userId);
  if (!server) {
    server = new FakeServer();
    server.pageSize = 2;
    accounts.set(userId, server);
  }
  return server;
}

async function routes(path: string, userId: string, request: Request): Promise<Response> {
  const server = account(userId);
  if (path === '/sets/sync') {
    const outcome = await server.push(((await request.json()) as { sets: SetIn[] }).sets);
    return outcome.kind === 'ok' ? json({ results: outcome.results }) : json({}, 500);
  }
  if (path === '/sets/changes') {
    const outcome = await server.pull(new URL(request.url).searchParams.get('since'));
    return outcome.kind === 'ok' ? json(outcome.page) : json({}, 422);
  }
  if (path === '/sets/day') return json({ sets: [...server.sets.values()] });
  if (path === '/metrics/week') return json(weekMetrics(Number(userId)));
  return json({}, 404);
}

/** What SyncProvider does when a session starts or ends. */
function mount() {
  let key: number | null = null;
  manager.subscribe(() => {
    const state = manager.getState();
    const session = state.status === 'signedIn' ? state.session : null;
    if ((session?.key ?? null) === key) return;
    key = session?.key ?? null;
    sync?.engine.dispose();
    sync = session && createSessionSync({ db, userId: session.userId, client: session.client });
    void sync?.engine.run('open');
  });
}

function session() {
  const state = manager.getState();
  if (state.status !== 'signedIn') throw new Error('not signed in');
  return state.session;
}

async function deviceSets(): Promise<string[]> {
  const rows = await db.all<{ client_id: string }>('SELECT client_id FROM sets ORDER BY client_id');
  return rows.map((r) => r.client_id);
}

function history(userId: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => {
    const item = payload({ performed_at: at(i), updated_at: at(i) });
    account(userId).write(item);
    return item.client_id;
  }).sort();
}

beforeEach(async () => {
  db = createTestDriver();
  await migrate(db);
  accounts = new Map();
  api = new FakeAuthApi(routes);
  sync = null;
  manager = createSessionManager({
    apiUrl: 'http://api.test',
    store: createTokenStore(memoryStorage()),
    fetch: api.fetch,
    logoutTimeoutMs: 20,
  });
  mount();
  await manager.restore();
});
afterEach(() => {
  sync?.engine.dispose();
  db.close();
});

test.each([
  ['with a page in flight', true],
  ['before the request of a page', false],
])('B signs in while A downloads (%s): no set of B on the device', async (_name, after) => {
  const ofA = history('1', 5);
  history('2', 5);
  // The first page is saved; the second is held.
  const first = api.hold('/sets/changes');
  await manager.signIn('1', 'x');
  await settle();
  const second = api.hold('/sets/changes', after);
  first.release();
  await settle();
  expect(second.arrived()).toBe(true);
  expect(await deviceSets()).toHaveLength(2);

  await manager.signOut();
  await manager.signIn('2', 'x');
  second.release();
  await settle();

  expect(sync?.owner()).toBe('foreign');
  expect(await deviceSets()).toHaveLength(2);
  expect((await deviceSets()).every((id) => ofA.includes(id))).toBe(true);
  expect(await getMeta(db, 'pull_cursor')).toBe('2');
  expect(account('2').pulls).toEqual([]);

  // A comes back: the download goes on and ends with every set of A and none of B.
  await manager.signOut();
  await manager.signIn('1', 'x');
  await settle();
  expect(await deviceSets()).toEqual(ofA);
});

test('B signs in between two batches of A: nothing of A goes to the account of B', async () => {
  await manager.signIn('1', 'x');
  await settle();
  const answer = api.hold('/sets/sync');
  for (let i = 0; i < 150; i += 1) {
    await recordSet(sync!.userDb, payload({ performed_at: at(i), updated_at: at(i) }), BENCH);
  }
  void sync!.engine.run('saved');
  await settle();
  expect(account('1').pushes.map((b) => b.length)).toEqual([100]);

  await manager.signOut();
  await manager.signIn('2', 'x');
  answer.release();
  await settle();

  expect(account('2').pushes).toEqual([]);
  expect(account('2').sets.size).toBe(0);
  expect(await pendingSummary(db)).toEqual({ pending: 150, errors: 0 });

  account('1').pageSize = 500;
  await manager.signOut();
  await manager.signIn('1', 'x');
  await settle();
  expect(account('1').sets.size).toBe(150);
  expect(await pendingSummary(db)).toEqual({ pending: 0, errors: 0 });
});

test('B cannot record on the device of A, and nothing of B reaches the account of A', async () => {
  await manager.signIn('1', 'x');
  await settle();
  await recordSet(sync!.userDb, payload(), BENCH);
  await sync!.engine.run('saved');
  await manager.signOut();
  await manager.signIn('2', 'x');
  await settle();

  await expect(recordSet(sync!.userDb, payload(), BENCH)).rejects.toThrow('another user');

  await manager.signOut();
  await manager.signIn('1', 'x');
  await settle();
  expect(account('1').sets.size).toBe(1);
  expect(await deviceSets()).toHaveLength(1);
});

test('the engine itself writes only for the owner of the device', async () => {
  history('1', 5);
  const page = api.hold('/sets/changes');
  await manager.signIn('1', 'x');
  await settle();
  expect(page.arrived()).toBe(true);

  // The session of A still runs: only the check inside the write can refuse the page.
  await setMeta(db, 'owner_user_id', '2');
  page.release();
  await settle();

  expect(await deviceSets()).toEqual([]);
  expect(await getMeta(db, 'pull_cursor')).toBeNull();
});

test('a device without sets: B downloads from the start, not from the cursor of A', async () => {
  const ofB = history('2', 3);
  await manager.signIn('1', 'x');
  await settle();
  await setMeta(db, 'pull_cursor', '2');
  await manager.signOut();
  await manager.signIn('2', 'x');
  await settle();

  expect(sync?.owner()).toBe('owner');
  expect(account('2').pulls[0]).toBeNull();
  expect(await deviceSets()).toEqual(ofB);
});

test('A signs out and in again during a cycle: the new cycle runs by itself to the end', async () => {
  const ofA = history('1', 5);
  const page = api.hold('/sets/changes');
  await manager.signIn('1', 'x');
  await settle();
  expect(page.arrived()).toBe(true);

  await manager.signOut();
  await manager.signIn('1', 'x');
  await settle();
  page.release();
  await settle();

  expect(await deviceSets()).toEqual(ofA);
  expect(await getMeta(db, 'pull_cursor')).toBe('5');
});

test('a renewal of the token during a cycle is not a new session: the cycle goes on', async () => {
  const ofA = history('1', 5);
  const page = api.hold('/sets/changes');
  await manager.signIn('1', 'x');
  await settle();
  const before = session();
  api.expireAccess('1');
  page.release();
  await settle();

  expect(api.requests.filter((r) => r.path === '/auth/refresh')).toHaveLength(1);
  expect(session()).toBe(before);
  expect(await deviceSets()).toEqual(ofA);
});

test('late answers of "Hoje" and "Semana" of A change nothing after the sign-in of B', async () => {
  history('1', 3);
  const page = api.hold('/sets/changes');
  await manager.signIn('1', 'x');
  await settle();
  const a = session();
  const { userDb } = sync!;
  const day = api.hold('/sets/day');
  const week = api.hold('/metrics/week');
  // As the "Hoje" screen does.
  const today = (async () => {
    const { data } = await a.client.GET('/sets/day');
    if (data) await mergeServerSets(userDb, data.sets);
  })().catch((err: Error) => err.name);
  const queries = createQueryClient();
  const refresh = refreshWeek({ queries, db, client: a.client, userId: a.userId });
  await settle();
  expect([day.arrived(), week.arrived()]).toEqual([true, true]);

  await manager.signOut();
  await manager.signIn('2', 'x');
  for (const hold of [page, day, week]) hold.release();
  await refresh;
  await settle();

  expect(await today).toBe('SessionEndedError');
  expect(sync?.owner()).toBe('owner');
  expect(await deviceSets()).toEqual([]);
  expect(await readWeekMetrics(db, '1')).toBeNull();
  queries.clear();
});
