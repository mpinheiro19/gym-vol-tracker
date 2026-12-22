import { type ApiClient, createApiClient } from '@gymvol/api-client';
import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { classifyError, HttpStatusError, rejectNonJsonResponses } from '../api/errors';
import { failureFromResponse, type RequestFailure } from '../api/messages';
import { createAuthedFetch, type RefreshResult } from './authFetch';
import { createTokenStore } from './tokenStore';
import { tokenUserId } from './tokenUser';

const REQUEST_TIMEOUT_MS = 10_000;
const LOGOUT_TIMEOUT_MS = 3_000;

export type SessionStatus = 'loading' | 'signedIn' | 'signedOut';

interface Session {
  status: SessionStatus;
  /** Signed-in user, read from the stored token, so it is known offline. Null when signed out. */
  userId: string | null;
  /** Set when the session ended because it could not be renewed. */
  notice: 'expired' | null;
  /** Client for protected routes: sends the access token and renews it on 401. */
  client: ApiClient;
  apiUrl: string;
  signIn(email: string, password: string): Promise<RequestFailure | null>;
  signOut(): Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside <SessionProvider>');
  return session;
}

/** Like AbortSignal.timeout, which not every React Native runtime provides. */
function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([promise, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);
}

export function SessionProvider({ apiUrl, children }: { apiUrl: string; children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [userId, setUserId] = useState<string | null>(null);
  const [notice, setNotice] = useState<'expired' | null>(null);

  const { store, publicClient, client } = useMemo(() => {
    const store = createTokenStore(SecureStore);
    // Without the token wrapper: login and refresh must not trigger a renewal themselves.
    const publicClient = createApiClient(apiUrl, { middleware: [rejectNonJsonResponses] });

    async function refresh(refreshToken: string): Promise<RefreshResult> {
      const { data, response } = await publicClient.POST('/auth/refresh', {
        body: { refresh_token: refreshToken },
        signal: timeoutSignal(REQUEST_TIMEOUT_MS),
      });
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

    const authedFetch = createAuthedFetch({
      fetch: (request) => fetch(request),
      store,
      refresh,
      onSessionExpired: () => {
        setStatus('signedOut');
        setUserId(null);
        setNotice('expired');
      },
      timeoutMs: REQUEST_TIMEOUT_MS,
    });
    const client = createApiClient(apiUrl, {
      fetch: authedFetch,
      middleware: [rejectNonJsonResponses],
    });
    return { store, publicClient, client };
  }, [apiUrl]);

  useEffect(() => {
    // No network call here: an invalid session is detected by the first request.
    store
      .load()
      .then((tokens) => {
        setUserId(tokens && tokenUserId(tokens.accessToken));
        setStatus(tokens ? 'signedIn' : 'signedOut');
      })
      .catch(() => setStatus('signedOut'));
  }, [store]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<RequestFailure | null> => {
      try {
        const { data, response } = await publicClient.POST('/auth/login', {
          body: { email, password },
          signal: timeoutSignal(REQUEST_TIMEOUT_MS),
        });
        if (!data) return failureFromResponse(response);
        await store.save({ accessToken: data.access_token, refreshToken: data.refresh_token });
        setNotice(null);
        setUserId(tokenUserId(data.access_token));
        setStatus('signedIn');
        return null;
      } catch (err) {
        return { kind: classifyError(err) };
      }
    },
    [publicClient, store],
  );

  const signOut = useCallback(async () => {
    const tokens = await store.load();
    if (tokens) {
      // Best effort: the local sign-out happens even if the API is unreachable.
      await withTimeout(
        client
          .POST('/auth/logout', { body: { refresh_token: tokens.refreshToken } })
          .catch(() => undefined),
        LOGOUT_TIMEOUT_MS,
      );
    }
    await store.clear();
    setNotice(null);
    setUserId(null);
    setStatus('signedOut');
  }, [client, store]);

  const value = useMemo(
    () => ({ status, userId, notice, client, apiUrl, signIn, signOut }),
    [status, userId, notice, client, apiUrl, signIn, signOut],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
