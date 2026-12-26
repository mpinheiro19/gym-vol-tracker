import type { ApiClient } from '@gymvol/api-client';
import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';

import type { RequestFailure } from '../api/messages';
import { createSessionManager } from './sessionManager';
import { createTokenStore } from './tokenStore';

export type SessionStatus = 'loading' | 'signedIn' | 'signedOut';

interface Session {
  status: SessionStatus;
  /** Different for every sign-in, even of the same user; null when signed out. */
  sessionKey: number | null;
  /** Signed-in user, read from the token, so it is known offline. Null when signed out. */
  userId: string | null;
  /**
   * Client for protected routes, of the current session only (ADR-0020). When signed out, one
   * without a token.
   */
  client: ApiClient;
  /** Set when the session ended because it could not be renewed. */
  notice: 'expired' | null;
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

/** Repeats the state of the session manager to React. */
export function SessionProvider({ apiUrl, children }: { apiUrl: string; children: ReactNode }) {
  const manager = useMemo(
    () =>
      createSessionManager({
        apiUrl,
        store: createTokenStore(SecureStore),
        fetch: (request) => fetch(request),
      }),
    [apiUrl],
  );
  const state = useSyncExternalStore(manager.subscribe, manager.getState);

  useEffect(() => {
    // No network call here: an invalid session is detected by the first request.
    void manager.restore();
  }, [manager]);

  const value = useMemo(() => {
    const session = state.status === 'signedIn' ? state.session : null;
    return {
      status: state.status,
      sessionKey: session?.key ?? null,
      userId: session?.userId ?? null,
      client: session?.client ?? manager.publicClient,
      notice: state.status === 'signedOut' ? state.notice : null,
      apiUrl,
      signIn: manager.signIn,
      signOut: manager.signOut,
    };
  }, [state, apiUrl, manager]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
