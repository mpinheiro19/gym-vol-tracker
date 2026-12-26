import { type ApiClient, createApiClient } from '@gymvol/api-client';

import { classifyError, HttpStatusError, rejectNonJsonResponses } from '../api/errors';
import { failureFromResponse, type RequestFailure } from '../api/messages';
import { createAuthedFetch, type RefreshResult } from './authFetch';
import type { Tokens, TokenStore } from './tokenStore';
import { tokenUserId } from './tokenUser';

const REQUEST_TIMEOUT_MS = 10_000;
const LOGOUT_TIMEOUT_MS = 3_000;

/** One sign-in, from "Entrar" (or reopening the app) to its end (ADR-0020). */
export interface ActiveSession {
  /** Different for every session, also of the same user. */
  key: number;
  userId: string;
  /** Sends the tokens of this session only, renews them on 401, and refuses to work after it. */
  client: ApiClient;
}

export type SessionState =
  | { status: 'loading' }
  /** `expired` when the session ended because it could not be renewed. */
  | { status: 'signedOut'; notice: 'expired' | null }
  | { status: 'signedIn'; session: ActiveSession };

export interface SessionManager {
  /** Without tokens: login, refresh and the public routes. */
  publicClient: ApiClient;
  getState(): SessionState;
  subscribe(listener: () => void): () => void;
  /** Reads the stored tokens when the app opens. No network call. */
  restore(): Promise<void>;
  signIn(email: string, password: string): Promise<RequestFailure | null>;
  signOut(): Promise<void>;
}

export interface SessionManagerOptions {
  apiUrl: string;
  /** Holds the tokens between two openings of the app; a session never reads them from here. */
  store: TokenStore;
  fetch: (request: Request) => Promise<Response>;
  logoutTimeoutMs?: number;
}

/** Runs a request with a time limit. AbortSignal.timeout is not in every React Native runtime. */
async function withDeadline<T>(ms: number, request: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await request(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/** Waits for `promise`, but no longer than `ms`. */
async function atMost(ms: number, promise: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([promise, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
  clearTimeout(timer);
}

/** The tokens of one session, in memory; every change also goes to the persistent store. */
function sessionTokens(initial: Tokens, persistent: TokenStore): TokenStore {
  let tokens: Tokens | null = initial;
  return {
    load: async () => tokens,
    save: (next) => {
      tokens = next;
      return persistent.save(next);
    },
    clear: () => {
      tokens = null;
      return persistent.clear();
    },
  };
}

export function createSessionManager({
  apiUrl,
  store,
  fetch,
  logoutTimeoutMs = LOGOUT_TIMEOUT_MS,
}: SessionManagerOptions): SessionManager {
  const listeners = new Set<() => void>();
  let state: SessionState = { status: 'loading' };
  let active: {
    session: ActiveSession;
    tokens: TokenStore;
    end: AbortController;
    /** The user asked to sign out: an expired session is no news. */
    leaving: boolean;
  } | null = null;
  let lastKey = 0;

  // Without the token wrapper: login and refresh must not trigger a renewal themselves.
  const publicClient = createApiClient(apiUrl, { fetch, middleware: [rejectNonJsonResponses] });

  function setState(next: SessionState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function refresh(refreshToken: string): Promise<RefreshResult> {
    const { data, response } = await withDeadline(REQUEST_TIMEOUT_MS, (signal) =>
      publicClient.POST('/auth/refresh', { body: { refresh_token: refreshToken }, signal }),
    );
    if (data) {
      return {
        kind: 'ok',
        tokens: { accessToken: data.access_token, refreshToken: data.refresh_token },
      };
    }
    if (response.status === 401) return { kind: 'rejected' };
    // A 5xx is not a verdict on the session: keep it and let the caller show the error.
    throw new HttpStatusError(response.status);
  }

  function start(userId: string, initial: Tokens) {
    active?.end.abort();
    const end = new AbortController();
    const tokens = sessionTokens(initial, store);
    const client = createApiClient(apiUrl, {
      fetch: createAuthedFetch({
        fetch,
        store: tokens,
        refresh,
        // Never called after the end of the session (see authFetch).
        onSessionExpired: () => finish(active?.leaving ? null : 'expired'),
        timeoutMs: REQUEST_TIMEOUT_MS,
        signal: end.signal,
      }),
      middleware: [rejectNonJsonResponses],
    });
    lastKey += 1;
    const session = { key: lastKey, userId, client };
    active = { session, tokens, end, leaving: false };
    setState({ status: 'signedIn', session });
  }

  function finish(notice: 'expired' | null) {
    active?.end.abort();
    active = null;
    setState({ status: 'signedOut', notice });
  }

  return {
    publicClient,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async restore() {
      const tokens = await store.load().catch(() => null);
      if (state.status !== 'loading') return;
      const userId = tokens && tokenUserId(tokens.accessToken);
      if (tokens && userId) start(userId, tokens);
      else finish(null);
    },
    async signIn(email, password) {
      try {
        const { data, response } = await withDeadline(REQUEST_TIMEOUT_MS, (signal) =>
          publicClient.POST('/auth/login', { body: { email, password }, signal }),
        );
        if (!data) return failureFromResponse(response);
        const userId = tokenUserId(data.access_token);
        // Without the user id the device data cannot be checked: an unexpected answer.
        if (userId === null) return { kind: 'http' };
        const tokens = { accessToken: data.access_token, refreshToken: data.refresh_token };
        await store.save(tokens);
        start(userId, tokens);
        return null;
      } catch (err) {
        return { kind: classifyError(err) };
      }
    },
    async signOut() {
      const leaving = active;
      if (!leaving) return;
      leaving.leaving = true;
      const tokens = await leaving.tokens.load();
      if (tokens) {
        // Best effort: the local sign-out happens even if the API is unreachable.
        await atMost(
          logoutTimeoutMs,
          leaving.session.client
            .POST('/auth/logout', { body: { refresh_token: tokens.refreshToken } })
            .catch(() => undefined),
        );
      }
      // The session may have expired meanwhile, and another one may have started.
      if (active !== leaving) return;
      // Ended before the store is cleared: nothing of this session is written after that.
      leaving.end.abort();
      await store.clear().catch(() => undefined);
      if (active === leaving) finish(null);
    },
  };
}
