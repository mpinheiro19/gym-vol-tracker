import type { Exercise } from '@gymvol/api-client';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';

import { classifyError } from '../api/errors';
import { failureFromResponse, requestFailureMessage } from '../api/messages';
import { useSession } from '../session/SessionProvider';

export type CatalogStatus =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'loaded' } | { kind: 'error'; message: string };

interface Catalog {
  status: CatalogStatus;
  /** Every exercise from the API, active or not; the last successful load is kept. */
  exercises: Exercise[];
  /** Fetches the catalog again (online only; the offline cache comes in slice 004). */
  reload(): Promise<void>;
}

const CatalogContext = createContext<Catalog | null>(null);

export function useCatalog(): Catalog {
  const catalog = useContext(CatalogContext);
  if (!catalog) throw new Error('useCatalog must be used inside <CatalogProvider>');
  return catalog;
}

/** In-memory catalog shared by the list, the detail and (slice 003) the exercise picker. */
export function CatalogProvider({ children }: { children: ReactNode }) {
  const { client, apiUrl } = useSession();
  const [status, setStatus] = useState<CatalogStatus>({ kind: 'idle' });
  const [exercises, setExercises] = useState<Exercise[]>([]);
  // Only the latest request may update the state.
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setStatus({ kind: 'loading' });
    try {
      const { data, response } = await client.GET('/exercises');
      if (request !== latest.current) return;
      if (data) {
        setExercises(data);
        setStatus({ kind: 'loaded' });
      } else if (response.status !== 401) {
        // On 401 the session has ended and the layout already moved to the login screen.
        setStatus({
          kind: 'error',
          message: requestFailureMessage(failureFromResponse(response), apiUrl),
        });
      }
    } catch (err) {
      if (request !== latest.current) return;
      setStatus({
        kind: 'error',
        message: requestFailureMessage({ kind: classifyError(err) }, apiUrl),
      });
    }
  }, [client, apiUrl]);

  const value = useMemo(() => ({ status, exercises, reload }), [status, exercises, reload]);
  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}
