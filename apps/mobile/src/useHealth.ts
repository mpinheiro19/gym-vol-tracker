import { createApiClient, type HealthResponse } from '@gymvol/api-client';
import { useCallback, useEffect, useMemo, useState } from 'react';

const REQUEST_TIMEOUT_MS = 5000;

export type HealthState =
  | { kind: 'loading' }
  | { kind: 'ok'; health: HealthResponse }
  | { kind: 'degraded'; health: HealthResponse }
  | { kind: 'error'; reason: 'network' | 'http'; url: string; message: string };

function isHealthResponse(body: unknown): body is HealthResponse {
  return (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as HealthResponse).status === 'string' &&
    typeof (body as HealthResponse).database === 'string'
  );
}

export function toHealthState(
  result: { data?: HealthResponse; error?: unknown; response: Response },
  apiUrl: string,
): HealthState {
  const { data, error, response } = result;
  if (response.ok && isHealthResponse(data)) {
    return { kind: 'ok', health: data };
  }
  if (response.status === 503 && isHealthResponse(error)) {
    // The API declares 503 with the same HealthResponse body.
    return { kind: 'degraded', health: error };
  }
  // Anything else (e.g. a proxy 502 with no body) is not a response from our API.
  return { kind: 'error', reason: 'http', url: apiUrl, message: `HTTP ${response.status}` };
}

export function useHealth(apiUrl: string) {
  const client = useMemo(() => createApiClient(apiUrl), [apiUrl]);
  const [state, setState] = useState<HealthState>({ kind: 'loading' });

  const refresh = useCallback(async () => {
    setState({ kind: 'loading' });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const result = await client.GET('/health', { signal: controller.signal });
      setState(toHealthState(result, apiUrl));
    } catch (err) {
      const message = controller.signal.aborted ? 'timeout' : String(err);
      setState({ kind: 'error', reason: 'network', url: apiUrl, message });
    } finally {
      clearTimeout(timeout);
    }
  }, [client, apiUrl]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { state, refresh };
}
