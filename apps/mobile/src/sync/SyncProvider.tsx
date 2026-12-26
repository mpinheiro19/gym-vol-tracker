import * as Network from 'expo-network';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { AppState } from 'react-native';

import { useDatabase } from '../db/DatabaseProvider';
import type { SqlDriver } from '../db/driver';
import { ownedDriver } from '../local/owner';
import { type PendingSummary, pendingSummary } from '../local/sets';
import { useSession } from '../session/SessionProvider';
import type { SyncReason } from './engine';
import { createSessionSync, type Owner } from './sessionSync';

interface Sync {
  /** What is still on the device only (US-3.3). */
  summary: PendingSummary;
  /** Changes whenever the local data may have changed: screens reload on it. */
  version: number;
  /** Grows once per finished sync cycle (push and pull done): the server has the latest data. */
  completedCycles: number;
  /** True when the signed-in user owns the device data: the API may update them. */
  ready: boolean;
  /** The device holds another user's sets: nothing is sent, mixed or changed (D7). */
  foreignData: boolean;
  /**
   * The database for writing sets, instead of `useDatabase()`: every write is refused if the
   * device data belong to someone else (ADR-0020).
   */
  userDb: SqlDriver;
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
 * Runs the sync engine of the signed-in session (ADR-0006, ADR-0020) and wires its triggers:
 * opening the app or signing in, coming back to the foreground, the network coming back, and
 * requests from the screens. Mounted once per session (see the key in the layout).
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const db = useDatabase();
  const { client, userId } = useSession();
  const [owner, setOwner] = useState<Owner>('unknown');
  const [summary, setSummary] = useState<PendingSummary>({ pending: 0, errors: 0 });
  const [version, setVersion] = useState(0);
  const [completedCycles, setCompletedCycles] = useState(0);

  // Null when signed out: no engine, and a database that refuses every write.
  const sync = useMemo(
    () => (userId === null ? null : createSessionSync({ db, userId, client, onOwner: setOwner })),
    [db, userId, client],
  );
  const engine = sync?.engine ?? null;
  const userDb = useMemo(() => sync?.userDb ?? ownedDriver(db, null), [sync, db]);

  const changed = useCallback(() => {
    setVersion((v) => v + 1);
    pendingSummary(db).then(setSummary, () => undefined);
  }, [db]);

  useEffect(() => {
    if (!engine) return;
    const unsubscribe = engine.subscribe(changed);
    const unsubscribeCycles = engine.subscribeCycles((result) => {
      if (result === 'done') setCompletedCycles((n) => n + 1);
    });
    changed();
    // Opening the app with a session, and every new sign-in.
    void engine.run('open');
    return () => {
      unsubscribe();
      unsubscribeCycles();
      engine.dispose();
    };
  }, [engine, changed]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void engine?.run('foreground');
    });
    return () => subscription.remove();
  }, [engine]);

  useEffect(() => {
    let last: boolean | null = null;
    const subscription = Network.addNetworkStateListener((state) => {
      const now = online(state);
      // Only the offline -> online edge; "not known" never blocks a push (plan, risks).
      if (last === false && now === true) void engine?.run('network');
      if (now !== null) last = now;
    });
    return () => subscription.remove();
  }, [engine]);

  const request = useCallback((reason: SyncReason) => void engine?.run(reason), [engine]);

  const ready = owner === 'owner';
  const foreignData = owner === 'foreign';
  const value = useMemo(
    () => ({ summary, version, completedCycles, ready, foreignData, userDb, request, changed }),
    [summary, version, completedCycles, ready, foreignData, userDb, request, changed],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
