import type { HealthResponse } from '@gymvol/api-client';

import { classifyError, UnexpectedResponseError } from './api/errors';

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

/** State for a request that threw instead of returning a response. */
export function healthErrorState(err: unknown, apiUrl: string): HealthState {
  switch (classifyError(err)) {
    case 'http':
      return {
        kind: 'error',
        reason: 'http',
        url: apiUrl,
        message:
          err instanceof UnexpectedResponseError
            ? `HTTP ${err.status} sem JSON`
            : 'resposta inválida',
      };
    case 'timeout':
      return { kind: 'error', reason: 'network', url: apiUrl, message: 'timeout' };
    case 'network':
      return { kind: 'error', reason: 'network', url: apiUrl, message: String(err) };
  }
}
