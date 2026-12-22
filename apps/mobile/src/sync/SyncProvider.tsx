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
import { getMeta, setMeta } from '../local/meta';
import { hasLocalData, type PendingSummary, pendingSummary } from '../local/sets';
import { useSession } from '../session/SessionProvider';
import { createSyncApi } from './api';
import { createSyncEngine, type Gate, type SyncReason } from './engine';
import { ownerVerdict } from './ownerCheck';

/** Whether the signed-in user owns the device data: checked once per sign-in (D6). */
type Owner = 'unknown' | 'owner' | 'foreign';

interface Sync {
  /** What is still on the device only (US-3.3). */
  summary: PendingSummary;
  /** Changes whenever the local data may have changed: screens reload on it. */
  version: number;
  /** Grows once per finished sync cycle (push and pull done): the server has the latest data. */
  completedCycles: number;
  /** True when the signed-in user owns the device data: the API may update them. */
  ready: boolean;
  /** The device holds another user's sets: nothing is sent or mixed (D6). */
  foreignData: boolean;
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
  const signedIn = status === 'signedIn';
  const signedInRef = useRef(signedIn);
  const ownerRef = useRef<Owner>('unknown');
  const [owner, setOwner] = useState<Owner>('unknown');
  const [summary, setSummary] = useState<PendingSummary>({ pending: 0, errors: 0 });
  const [version, setVersion] = useState(0);
  const [completedCycles, setCompletedCycles] = useState(0);

  const engine = useMemo(() => {
    function settle(value: Owner) {
      ownerRef.current = value;
      setOwner(value);
    }

    // Before every cycle; asks the API only until the owner is known for this sign-in.
    async function gate(): Promise<Gate> {
      if (!signedInRef.current) return 'blocked';
      if (ownerRef.current === 'owner') return 'open';
      if (ownerRef.current === 'foreign') return 'blocked';
      try {
        const { data, response } = await client.GET('/profile');
        if (!data) return response.status === 401 ? 'blocked' : 'unreachable';
        const verdict = ownerVerdict(
          await getMeta(db, 'owner_user_id'),
          data.id,
          await hasLocalData(db),
        );
        if (verdict === 'foreign') {
          settle('foreign');
          return 'blocked';
        }
        if (verdict === 'claim') await setMeta(db, 'owner_user_id', String(data.id));
        settle('owner');
        return 'open';
      } catch {
        return 'unreachable';
      }
    }

    return createSyncEngine({ db, api: createSyncApi(client), gate });
  }, [db, client]);

  const changed = useCallback(() => {
    setVersion((v) => v + 1);
    pendingSummary(db).then(setSummary, () => undefined);
  }, [db]);

  useEffect(() => {
    const unsubscribe = engine.subscribe(changed);
    const unsubscribeCycles = engine.subscribeCycles((result) => {
      if (result === 'done') setCompletedCycles((n) => n + 1);
    });
    changed();
    return () => {
      unsubscribe();
      unsubscribeCycles();
      engine.dispose();
    };
  }, [engine, changed]);

  // Opening the app with a session, and every new sign-in (whose owner is checked again).
  useEffect(() => {
    signedInRef.current = signedIn;
    ownerRef.current = 'unknown';
    setOwner('unknown');
    if (signedIn) void engine.run('open');
  }, [engine, signedIn]);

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

  const ready = signedIn && owner === 'owner';
  const foreignData = signedIn && owner === 'foreign';
  const value = useMemo(
    () => ({ summary, version, completedCycles, ready, foreignData, request, changed }),
    [summary, version, completedCycles, ready, foreignData, request, changed],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
