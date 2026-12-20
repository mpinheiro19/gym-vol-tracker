import * as Network from 'expo-network';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import { useDatabase } from '../db/DatabaseProvider';
import { type PendingSummary, pendingSummary } from '../local/sets';
import { useSession } from '../session/SessionProvider';
import { createSyncApi } from './api';
import { createSyncEngine, type SyncReason } from './engine';

interface Sync {
  /** What is still on the device only (US-3.3). */
  summary: PendingSummary;
  /** Changes whenever the local data may have changed: screens reload on it. */
  version: number;
  /** True when the engine may talk to the API for these local data. */
  ready: boolean;
  /** Asks for a sync cycle (after a save, a tap on the indicator…). */
  request(reason: SyncReason): void;
  /** Re-reads the summary and bumps `version` after a local write outside the engine. */
  changed(): void;
}

const SyncContext = createContext<Sync | null>(null);

export function useSync(): Sync {
  const sync = useContext(SyncContext);
  if (!sync) throw new Error('useSync must be used inside <SyncProvider>');
  return sync;
}

/** Network reachability as "online" (true), "offline" (false) or "not known" (null). */
function online(state: Network.NetworkState): boolean | null {
  if (state.isConnected === false || state.isInternetReachable === false) return false;
  if (state.isConnected && state.isInternetReachable) return true;
  return null;
}

/**
 * Runs the sync engine for the signed-in session (ADR-0006) and wires its triggers: opening the
 * app or signing in, coming back to the foreground, the network coming back, and requests from
 * the screens.
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const db = useDatabase();
  const { client, status } = useSession();
  const ready = status === 'signedIn';
  const readyRef = useRef(ready);
  const [summary, setSummary] = useState<PendingSummary>({ pending: 0, errors: 0 });
  const [version, setVersion] = useState(0);

  const engine = useMemo(
    () => createSyncEngine({ db, api: createSyncApi(client), isEnabled: () => readyRef.current }),
    [db, client],
  );

  const changed = useCallback(() => {
    setVersion((v) => v + 1);
    pendingSummary(db).then(setSummary, () => undefined);
  }, [db]);

  useEffect(() => {
    const unsubscribe = engine.subscribe(changed);
    changed();
    return () => {
      unsubscribe();
      engine.dispose();
    };
  }, [engine, changed]);

  // Opening the app with a session, and every new sign-in.
  useEffect(() => {
    readyRef.current = ready;
    if (ready) void engine.run('open');
  }, [engine, ready]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void engine.run('foreground');
    });
    return () => subscription.remove();
  }, [engine]);

  useEffect(() => {
    let last: boolean | null = null;
    const subscription = Network.addNetworkStateListener((state) => {
      const now = online(state);
      // Only the offline -> online edge; "not known" never blocks a push (plan, risks).
      if (last === false && now === true) void engine.run('network');
      if (now !== null) last = now;
    });
    return () => subscription.remove();
  }, [engine]);

  const request = useCallback((reason: SyncReason) => void engine.run(reason), [engine]);

  const value = useMemo(
    () => ({ summary, version, ready, request, changed }),
    [summary, version, ready, request, changed],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
