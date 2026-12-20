import { createApiClient } from '@gymvol/api-client';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { rejectNonJsonResponses } from './api/errors';
import { healthErrorState, type HealthState, toHealthState } from './health';

export type { HealthState };

const REQUEST_TIMEOUT_MS = 5000;

export function useHealth(apiUrl: string) {
  // /health is public (ADR-0014): no session needed.
  const client = useMemo(
    () => createApiClient(apiUrl, { middleware: [rejectNonJsonResponses] }),
    [apiUrl],
  );
  const [state, setState] = useState<HealthState>({ kind: 'loading' });

  const refresh = useCallback(async () => {
    setState({ kind: 'loading' });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const result = await client.GET('/health', { signal: controller.signal });
      setState(toHealthState(result, apiUrl));
    } catch (err) {
      setState(healthErrorState(err, apiUrl));
    } finally {
      clearTimeout(timeout);
    }
  }, [client, apiUrl]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { state, refresh };
}
