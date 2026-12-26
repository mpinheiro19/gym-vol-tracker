import type { Tokens, TokenStore } from './tokenStore';

export type RefreshResult = { kind: 'ok'; tokens: Tokens } | { kind: 'rejected' };

/** The session that made the request is over: its answer must not be used (ADR-0020). */
export class SessionEndedError extends Error {
  constructor() {
    super('The session ended');
    this.name = 'SessionEndedError';
  }
}

export interface AuthedFetchOptions {
  fetch: (request: Request) => Promise<Response>;
  store: TokenStore;
  /** Exchanges a refresh token. Resolves `rejected` on 401; throws on network errors. */
  refresh: (refreshToken: string) => Promise<RefreshResult>;
  /** Called once each time the session ends because it could not be renewed. */
  onSessionExpired: () => void;
  timeoutMs: number;
  /**
   * Aborted when the session ends. From then on every request, running or new, rejects with
   * SessionEndedError, and a renewal in flight changes nothing.
   */
  signal?: AbortSignal;
}

/**
 * A fetch for openapi-fetch that sends the access token and, on 401, renews the pair once and
 * retries. Renewal is single-flight: concurrent 401s share one refresh call, because refresh
 * tokens rotate and a second refresh with the same token would end the session. Renewal is
 * reactive only (on 401): the phone clock is not trusted to read `exp`.
 */
export function createAuthedFetch(options: AuthedFetchOptions) {
  const { store, refresh, onSessionExpired, timeoutMs, signal } = options;
  let renewal: Promise<string | null> | null = null;

  /**
   * Waits, then checks the session: not every fetch honors the abort signal, so the check comes
   * after each wait, whether it succeeded or failed.
   */
  async function whileActive<T>(promise: Promise<T>): Promise<T> {
    try {
      return await promise;
    } finally {
      assertActive();
    }
  }

  function assertActive() {
    if (signal?.aborted) throw new SessionEndedError();
  }

  async function send(request: Request, accessToken: string | undefined): Promise<Response> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (request.signal.aborted) abort();
    request.signal.addEventListener('abort', abort);
    signal?.addEventListener('abort', abort);
    const timer = setTimeout(abort, timeoutMs);
    const headers = new Headers(request.headers);
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    try {
      return await whileActive(
        options.fetch(new Request(request, { headers, signal: controller.signal })),
      );
    } finally {
      clearTimeout(timer);
      request.signal.removeEventListener('abort', abort);
      signal?.removeEventListener('abort', abort);
    }
  }

  async function renewOnce(): Promise<string | null> {
    const current = await whileActive(store.load());
    if (!current) {
      onSessionExpired();
      return null;
    }
    // A network error propagates and keeps the session: the user is offline, not signed out.
    const result = await whileActive(refresh(current.refreshToken));
    if (result.kind === 'rejected') {
      await whileActive(store.clear());
      onSessionExpired();
      return null;
    }
    await whileActive(store.save(result.tokens));
    return result.tokens.accessToken;
  }

  function renew(): Promise<string | null> {
    renewal ??= renewOnce().finally(() => {
      renewal = null;
    });
    return renewal;
  }

  return async function authedFetch(request: Request): Promise<Response> {
    assertActive();
    // Kept before sending, so a request with a body can be sent again.
    const retry = request.clone();
    const sentToken = (await whileActive(store.load()))?.accessToken;
    const response = await send(request, sentToken);
    if (response.status !== 401) return response;

    const current = await whileActive(store.load());
    const accessToken =
      current && current.accessToken !== sentToken
        ? current.accessToken // another request renewed the pair meanwhile
        : await renew();
    if (accessToken === null) return response;
    return send(retry, accessToken);
  };
}
