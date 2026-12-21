import type { Exercise } from '@gymvol/api-client';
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

import { classifyError } from '../api/errors';
import { failureFromResponse, requestFailureMessage } from '../api/messages';
import { useDatabase } from '../db/DatabaseProvider';
import { readCatalog, writeCatalog } from '../local/catalog';
import { useSession } from '../session/SessionProvider';
import {
  type CatalogStatus,
  statusAfterFailure,
  statusFromCache,
  statusWhileLoading,
} from './catalogState';

export type { CatalogStatus };

interface Catalog {
  status: CatalogStatus;
  /** Every exercise, active or not: the device cache, then the latest API answer. */
  exercises: Exercise[];
  /** Fetches the catalog from the API and refreshes the cache; offline keeps the cache. */
  reload(): Promise<void>;
}

const CatalogContext = createContext<Catalog | null>(null);

export function useCatalog(): Catalog {
  const catalog = useContext(CatalogContext);
  if (!catalog) throw new Error('useCatalog must be used inside <CatalogProvider>');
  return catalog;
}

/**
 * Catalog shared by the list, the detail and the exercise picker. Read from the SQLite cache
 * first, so it works offline (slice 004), and refreshed from GET /exercises when possible.
 */
export function CatalogProvider({ children }: { children: ReactNode }) {
  const db = useDatabase();
  const { client, apiUrl, status: session } = useSession();
  const [status, setStatus] = useState<CatalogStatus>({ kind: 'idle' });
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const hasData = useRef(false);
  // Only the latest request may update the state.
  const latest = useRef(0);

  const show = useCallback((list: Exercise[]) => {
    hasData.current = true;
    setExercises(list);
  }, []);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setStatus(statusWhileLoading(hasData.current));
    try {
      const { data, response } = await client.GET('/exercises');
      if (request !== latest.current) return;
      if (data) {
        show(data);
        setStatus({ kind: 'loaded' });
        // The whole list replaces the cache; a write error only costs the offline copy.
        await writeCatalog(db, data).catch(() => undefined);
      } else if (response.status !== 401) {
        // On 401 the session has ended and the layout already moved to the login screen.
        setStatus(
          statusAfterFailure(
            hasData.current,
            requestFailureMessage(failureFromResponse(response), apiUrl),
          ),
        );
      }
    } catch (err) {
      if (request !== latest.current) return;
      setStatus(
        statusAfterFailure(
          hasData.current,
          requestFailureMessage({ kind: classifyError(err) }, apiUrl),
        ),
      );
    }
  }, [client, apiUrl, db, show]);

  useEffect(() => {
    if (session !== 'signedIn') return;
    let active = true;
    void (async () => {
      const cached = await readCatalog(db).catch(() => null);
      if (!active) return;
      // A request that already answered wins over the cache.
      if (cached && !hasData.current) {
        show(cached);
        setStatus(statusFromCache(true));
      }
      void reload();
    })();
    return () => {
      active = false;
    };
  }, [db, session, reload, show]);

  const value = useMemo(() => ({ status, exercises, reload }), [status, exercises, reload]);
  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}
