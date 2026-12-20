import { createApiClient, type HealthResponse } from '@gymvol/api-client';
import { useCallback, useEffect, useMemo, useState } from 'react';

const REQUEST_TIMEOUT_MS = 5000;

export type HealthState =
  | { kind: 'loading' }
  | { kind: 'ok'; health: HealthResponse }
  | { kind: 'degraded'; health: HealthResponse }
  | { kind: 'error'; url: string; message: string };

export function useHealth(apiUrl: string) {
  const client = useMemo(() => createApiClient(apiUrl), [apiUrl]);
  const [state, setState] = useState<HealthState>({ kind: 'loading' });

  const refresh = useCallback(async () => {
    setState({ kind: 'loading' });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const { data, error } = await client.GET('/health', { signal: controller.signal });
      if (data) {
        setState({ kind: 'ok', health: data });
      } else if (error) {
        // The API declares 503 with the same HealthResponse body.
        setState({ kind: 'degraded', health: error });
      }
    } catch (err) {
      const message = controller.signal.aborted ? 'timeout' : String(err);
      setState({ kind: 'error', url: apiUrl, message });
    } finally {
      clearTimeout(timeout);
    }
  }, [client, apiUrl]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { state, refresh };
}
