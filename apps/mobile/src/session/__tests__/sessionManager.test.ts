import { createSessionManager, type SessionManager } from '../sessionManager';
import { createTokenStore, SESSION_KEY } from '../tokenStore';
import { FakeAuthApi, json, settle } from './fakeAuthApi';
import { memoryStorage } from './memoryStorage';

let api: FakeAuthApi;
let storage: ReturnType<typeof memoryStorage>;

const profile = async (_path: string, userId: string) => json({ id: Number(userId) });

function open(): SessionManager {
  return createSessionManager({
    apiUrl: 'http://api.test',
    store: createTokenStore(storage),
    fetch: api.fetch,
    logoutTimeoutMs: 20,
  });
}

function current(manager: SessionManager) {
  const state = manager.getState();
  if (state.status !== 'signedIn') throw new Error(`not signed in: ${state.status}`);
  return state.session;
}

function storedUser(): string | null {
  const raw = storage.data.get(SESSION_KEY);
  return raw ? (JSON.parse(raw) as { refreshToken: string }).refreshToken.slice(2) : null;
}

beforeEach(() => {
  api = new FakeAuthApi(profile);
  storage = memoryStorage();
});

test('without stored tokens the app opens signed out', async () => {
  const manager = open();
  expect(manager.getState()).toEqual({ status: 'loading' });

  await manager.restore();

  expect(manager.getState()).toEqual({ status: 'signedOut', notice: null });
});

test('sign in, then reopen the app: the same user, with no network call', async () => {
  const first = open();
  await first.restore();
  const listener = jest.fn();
  first.subscribe(listener);

  expect(await first.signIn('1', 'secret')).toBeNull();
  expect(current(first).userId).toBe('1');
  expect(listener).toHaveBeenCalledTimes(1);

  const calls = api.requests.length;
  const reopened = open();
  await reopened.restore();
  expect(current(reopened).userId).toBe('1');
  expect(api.requests).toHaveLength(calls);
  expect((await current(reopened).client.GET('/profile')).data).toEqual({ id: 1 });
});

test('a refused login keeps the app signed out', async () => {
  const manager = createSessionManager({
    apiUrl: 'http://api.test',
    store: createTokenStore(storage),
    fetch: async () => json({ detail: 'invalid_credentials' }, 401),
  });
  await manager.restore();

  expect(await manager.signIn('1', 'x')).toMatchObject({ kind: 'status', status: 401 });
  expect(manager.getState().status).toBe('signedOut');
});

test('a token without a readable user id is an unexpected answer, and nothing is stored', async () => {
  const manager = createSessionManager({
    apiUrl: 'http://api.test',
    store: createTokenStore(storage),
    fetch: async () => json({ access_token: 'opaque', refresh_token: 'r' }),
  });
  await manager.restore();

  expect(await manager.signIn('1', 'x')).toEqual({ kind: 'http' });
  expect(manager.getState().status).toBe('signedOut');
  expect(storage.data.size).toBe(0);

  storage = memoryStorage({
    [SESSION_KEY]: JSON.stringify({ accessToken: 'opaque', refreshToken: 'r' }),
  });
  const reopened = open();
  await reopened.restore();
  expect(reopened.getState()).toEqual({ status: 'signedOut', notice: null });
});

test('every sign-in is a new session, also of the same user; a renewal is not', async () => {
  const manager = open();
  await manager.restore();
  await manager.signIn('1', 'x');
  const first = current(manager);

  api.expireAccess('1');
  expect((await first.client.GET('/profile')).data).toEqual({ id: 1 });
  expect(current(manager)).toBe(first);

  await manager.signOut();
  await manager.signIn('1', 'x');
  expect(current(manager).key).not.toBe(first.key);
  await expect(first.client.GET('/profile')).rejects.toThrow('The session ended');
});

test('sign out with a slow API: signed out after the limit, tokens gone', async () => {
  const manager = open();
  await manager.restore();
  await manager.signIn('1', 'x');
  const logout = api.hold('/auth/logout');

  await manager.signOut();

  expect(logout.arrived()).toBe(true);
  logout.release();
  expect(manager.getState()).toEqual({ status: 'signedOut', notice: null });
  expect(storage.data.size).toBe(0);
});

test('a session that cannot be renewed ends with a notice', async () => {
  const manager = open();
  await manager.restore();
  await manager.signIn('1', 'x');
  api.expireAccess('1');
  api.revoke('1');

  await current(manager)
    .client.GET('/profile')
    .catch(() => undefined);

  expect(manager.getState()).toEqual({ status: 'signedOut', notice: 'expired' });
  expect(storage.data.size).toBe(0);
});

test.each(['accepted', 'refused'])(
  'a renewal of A that ends (%s) after the sign-in of B changes nothing of B',
  async (outcome) => {
    const manager = open();
    await manager.restore();
    await manager.signIn('1', 'x');
    api.expireAccess('1');
    if (outcome === 'refused') api.revoke('1');
    const refresh = api.hold('/auth/refresh');
    const late = current(manager).client.GET('/profile');
    const lateOutcome = late.then(
      () => 'answered',
      (err: Error) => err.name,
    );
    await settle();
    expect(refresh.arrived()).toBe(true);

    await manager.signOut();
    await manager.signIn('2', 'x');
    refresh.release();

    expect(await lateOutcome).toBe('SessionEndedError');
    await settle();
    expect(current(manager).userId).toBe('2');
    expect(storedUser()).toBe('2');
    // Nothing of A was sent again with the token of B.
    expect(api.requests.filter((r) => r.path === '/profile' && r.userId === '2')).toEqual([]);
  },
);

test('a 401 of A that arrives after the sign-in of B is not repeated with the token of B', async () => {
  const manager = open();
  await manager.restore();
  await manager.signIn('1', 'x');
  api.expireAccess('1');
  const answer = api.hold('/profile');
  const late = current(manager)
    .client.GET('/profile')
    .catch((err: Error) => err.name);
  await settle();

  await manager.signOut();
  await manager.signIn('2', 'x');
  const before = api.requests.length;
  answer.release();

  expect(await late).toBe('SessionEndedError');
  await settle();
  // Neither a renewal nor a second attempt.
  expect(api.requests).toHaveLength(before);
});

test('a token write of A still running at the sign-out does not replace the tokens of B', async () => {
  const manager = open();
  await manager.restore();
  await manager.signIn('1', 'x');
  api.expireAccess('1');
  let finishWrite: () => void = () => undefined;
  const write = storage.setItemAsync as jest.Mock;
  write.mockImplementationOnce(async (key: string, value: string) => {
    await new Promise<void>((resolve) => (finishWrite = resolve));
    storage.data.set(key, value);
  });
  const late = current(manager)
    .client.GET('/profile')
    .catch((err: Error) => err.name);
  await settle();

  // B signs in as soon as the app lets it, with the write of A still running.
  const switched = manager.signOut().then(() => manager.signIn('2', 'x'));
  await new Promise((resolve) => setTimeout(resolve, 60));
  finishWrite();
  await switched;
  await late;
  await settle();

  expect(storedUser()).toBe('2');
});

test('a renewal that ends while the sign-out clears the store writes nothing', async () => {
  const manager = open();
  await manager.restore();
  await manager.signIn('1', 'x');
  api.expireAccess('1');
  const refresh = api.hold('/auth/refresh');
  const late = current(manager)
    .client.GET('/profile')
    .catch((err: Error) => err.name);
  await settle();
  let finishDelete: () => void = () => undefined;
  (storage.deleteItemAsync as jest.Mock).mockImplementationOnce(async (key: string) => {
    storage.data.delete(key);
    await new Promise<void>((resolve) => (finishDelete = resolve));
  });

  const leaving = manager.signOut();
  await new Promise((resolve) => setTimeout(resolve, 60));
  refresh.release();
  await settle();
  finishDelete();
  await leaving;

  expect(await late).toBe('SessionEndedError');
  await settle();
  expect(storage.data.size).toBe(0);
});

test('signing out of a session already refused by the API shows no notice', async () => {
  const manager = open();
  await manager.restore();
  await manager.signIn('1', 'x');
  api.expireAccess('1');
  api.revoke('1');

  await manager.signOut();

  expect(manager.getState()).toEqual({ status: 'signedOut', notice: null });
  expect(storage.data.size).toBe(0);
});

test('a slow sign-out of A never ends the session that B started after A expired', async () => {
  const manager = open();
  await manager.restore();
  await manager.signIn('1', 'x');
  const a = current(manager);
  const logout = api.hold('/auth/logout');
  const leaving = manager.signOut();
  await settle();
  api.expireAccess('1');
  api.revoke('1');
  await a.client.GET('/profile').catch(() => undefined);
  // The user asked to leave: no "session expired" notice.
  expect(manager.getState()).toEqual({ status: 'signedOut', notice: null });

  await manager.signIn('2', 'x');
  logout.release();
  await leaving;

  expect(current(manager).userId).toBe('2');
  expect(storedUser()).toBe('2');
});

test('a failure of the secure store does not keep the user from signing out', async () => {
  const manager = open();
  await manager.restore();
  await manager.signIn('1', 'x');
  (storage.deleteItemAsync as jest.Mock).mockRejectedValueOnce(new Error('keystore'));

  await manager.signOut();

  expect(manager.getState().status).toBe('signedOut');
});
