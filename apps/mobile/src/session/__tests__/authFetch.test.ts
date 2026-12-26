import { createAuthedFetch, type RefreshResult, SessionEndedError } from '../authFetch';
import { createTokenStore, type Tokens } from '../tokenStore';
import { memoryStorage } from './memoryStorage';

const URL = 'http://api.test/profile';

/** A fake API: accepts only the current access token. */
function fakeApi(initialValidToken: string) {
  let validToken = initialValidToken;
  const seen: { auth: string | null; body: string }[] = [];
  const fetch = jest.fn(async (request: Request) => {
    const auth = request.headers.get('Authorization');
    seen.push({ auth, body: await request.text() });
    return auth === `Bearer ${validToken}`
      ? Response.json({ ok: true })
      : Response.json({ detail: 'invalid_token' }, { status: 401 });
  });
  return {
    fetch,
    seen,
    rotate(token: string) {
      validToken = token;
    },
  };
}

async function setup(tokens: Tokens | null, refresh: (token: string) => Promise<RefreshResult>) {
  const store = createTokenStore(memoryStorage());
  if (tokens) await store.save(tokens);
  const onSessionExpired = jest.fn();
  const refreshMock = jest.fn(refresh);
  return { store, onSessionExpired, refresh: refreshMock };
}

const OLD = { accessToken: 'a1', refreshToken: 'r1' };
const NEW = { accessToken: 'a2', refreshToken: 'r2' };

function authedFetch(
  api: ReturnType<typeof fakeApi>,
  ctx: Awaited<ReturnType<typeof setup>>,
  timeoutMs = 10_000,
) {
  return createAuthedFetch({
    fetch: api.fetch,
    store: ctx.store,
    refresh: ctx.refresh,
    onSessionExpired: ctx.onSessionExpired,
    timeoutMs,
  });
}

describe('authedFetch', () => {
  it('sends the access token', async () => {
    const api = fakeApi('a1');
    const ctx = await setup(OLD, async () => ({ kind: 'rejected' }));

    const response = await authedFetch(api, ctx)(new Request(URL));

    expect(response.status).toBe(200);
    expect(api.seen[0].auth).toBe('Bearer a1');
    expect(ctx.refresh).not.toHaveBeenCalled();
  });

  it('renews on 401, retries with the new token and stores the new pair', async () => {
    const api = fakeApi('a2');
    const ctx = await setup(OLD, async () => ({ kind: 'ok', tokens: NEW }));

    const response = await authedFetch(api, ctx)(new Request(URL));

    expect(response.status).toBe(200);
    expect(ctx.refresh).toHaveBeenCalledWith('r1');
    expect(api.seen.map((s) => s.auth)).toEqual(['Bearer a1', 'Bearer a2']);
    expect(await ctx.store.load()).toEqual(NEW);
  });

  it('makes exactly one refresh for concurrent 401s', async () => {
    const api = fakeApi('a2');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const ctx = await setup(OLD, async () => {
      await gate;
      return { kind: 'ok', tokens: NEW };
    });
    const fetchWithAuth = authedFetch(api, ctx);

    const pending = [1, 2, 3].map(() => fetchWithAuth(new Request(URL)));
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    const responses = await Promise.all(pending);

    expect(ctx.refresh).toHaveBeenCalledTimes(1);
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(api.seen.filter((s) => s.auth === 'Bearer a2')).toHaveLength(3);
  });

  it('does not renew again when another request already renewed', async () => {
    const api = fakeApi('a2');
    const ctx = await setup(OLD, async () => ({ kind: 'ok', tokens: NEW }));
    const fetchWithAuth = authedFetch(api, ctx);
    // The first request renews; the second was sent with the old token before that.
    let resolveSlow!: (r: Response) => void;
    api.fetch.mockImplementationOnce(
      (request: Request) =>
        new Promise((resolve) => {
          void request.text();
          resolveSlow = resolve;
        }),
    );

    const slow = fetchWithAuth(new Request(URL));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fetchWithAuth(new Request(URL));
    resolveSlow(Response.json({ detail: 'invalid_token' }, { status: 401 }));
    const response = await slow;

    expect(response.status).toBe(200);
    expect(ctx.refresh).toHaveBeenCalledTimes(1);
  });

  it('clears the session and reports it once when the refresh is rejected', async () => {
    const api = fakeApi('other');
    const ctx = await setup(OLD, async () => ({ kind: 'rejected' }));
    const fetchWithAuth = authedFetch(api, ctx);

    const responses = await Promise.all([
      fetchWithAuth(new Request(URL)),
      fetchWithAuth(new Request(URL)),
    ]);

    expect(responses.map((r) => r.status)).toEqual([401, 401]);
    expect(await ctx.store.load()).toBeNull();
    expect(ctx.onSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('keeps the session when the refresh fails with a network error', async () => {
    const api = fakeApi('a2');
    const ctx = await setup(OLD, async () => {
      throw new TypeError('Network request failed');
    });

    await expect(authedFetch(api, ctx)(new Request(URL))).rejects.toThrow('Network request failed');

    expect(await ctx.store.load()).toEqual(OLD);
    expect(ctx.onSessionExpired).not.toHaveBeenCalled();
  });

  it('reports an expired session when there are no tokens', async () => {
    const api = fakeApi('a1');
    const ctx = await setup(null, async () => ({ kind: 'rejected' }));

    const response = await authedFetch(api, ctx)(new Request(URL));

    expect(response.status).toBe(401);
    expect(ctx.onSessionExpired).toHaveBeenCalledTimes(1);
    expect(ctx.refresh).not.toHaveBeenCalled();
  });

  it('keeps the body when a POST is retried', async () => {
    const api = fakeApi('a2');
    const ctx = await setup(OLD, async () => ({ kind: 'ok', tokens: NEW }));
    const request = new Request(URL, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Novo' }),
      headers: { 'content-type': 'application/json' },
    });

    await authedFetch(api, ctx)(request);

    expect(api.seen.map((s) => s.body)).toEqual(['{"name":"Novo"}', '{"name":"Novo"}']);
  });

  it('aborts a request that takes longer than the timeout', async () => {
    const api = fakeApi('a1');
    api.fetch.mockImplementationOnce(
      (request: Request) =>
        new Promise((_, reject) => {
          request.signal.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    );
    const ctx = await setup(OLD, async () => ({ kind: 'rejected' }));

    await expect(authedFetch(api, ctx, 20)(new Request(URL))).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});

describe('after the end of the session', () => {
  function held() {
    let release!: (response: Response) => void;
    // Like some React Native fetch implementations, it ignores the abort signal.
    const fetch = jest.fn(
      (_request: Request) => new Promise<Response>((resolve) => (release = resolve)),
    );
    return { fetch, release: (response: Response) => release(response) };
  }

  async function ended(refresh: (token: string) => Promise<RefreshResult>) {
    const ctx = await setup(OLD, refresh);
    const end = new AbortController();
    return { ctx, end };
  }

  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  it.each([200, 401])('drops a late %s, without renewing or sending again', async (status) => {
    const api = held();
    const { ctx, end } = await ended(async () => ({ kind: 'ok', tokens: NEW }));
    const fetchWithAuth = createAuthedFetch({
      ...ctx,
      fetch: api.fetch,
      timeoutMs: 10_000,
      signal: end.signal,
    });

    const late = fetchWithAuth(new Request(URL));
    await tick();
    end.abort();
    api.release(Response.json({}, { status }));

    await expect(late).rejects.toBeInstanceOf(SessionEndedError);
    expect(api.fetch).toHaveBeenCalledTimes(1);
    expect(ctx.refresh).not.toHaveBeenCalled();
  });

  it.each<RefreshResult>([{ kind: 'ok', tokens: NEW }, { kind: 'rejected' }])(
    'a renewal that ends late ($kind) changes no token and reports nothing',
    async (result) => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const api = fakeApi('a2');
      const { ctx, end } = await ended(async () => {
        await gate;
        return result;
      });
      const late = createAuthedFetch({
        ...ctx,
        fetch: api.fetch,
        timeoutMs: 10_000,
        signal: end.signal,
      })(new Request(URL));
      await tick();
      expect(ctx.refresh).toHaveBeenCalledTimes(1);

      end.abort();
      release();

      await expect(late).rejects.toBeInstanceOf(SessionEndedError);
      expect(await ctx.store.load()).toEqual(OLD);
      expect(ctx.onSessionExpired).not.toHaveBeenCalled();
      expect(api.seen).toHaveLength(1);
    },
  );

  it('refuses a new request', async () => {
    const api = fakeApi('a1');
    const { ctx, end } = await ended(async () => ({ kind: 'rejected' }));
    end.abort();

    await expect(
      createAuthedFetch({ ...ctx, fetch: api.fetch, timeoutMs: 10_000, signal: end.signal })(
        new Request(URL),
      ),
    ).rejects.toBeInstanceOf(SessionEndedError);
    expect(api.fetch).not.toHaveBeenCalled();
  });
});
