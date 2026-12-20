import { createApiClient } from '@gymvol/api-client';

import { rejectNonJsonResponses } from '../api/errors';
import { healthErrorState, toHealthState } from '../health';

const URL = 'http://api.test';

async function stateFor(response: Response | Error | DOMException) {
  const client = createApiClient(URL, {
    fetch: async () => {
      if (!(response instanceof Response)) throw response;
      return response;
    },
    middleware: [rejectNonJsonResponses],
  });
  try {
    return toHealthState(await client.GET('/health'), URL);
  } catch (err) {
    return healthErrorState(err, URL);
  }
}

describe('health state', () => {
  it('is ok for a 200 HealthResponse', async () => {
    expect(await stateFor(Response.json({ status: 'ok', database: 'ok' }))).toEqual({
      kind: 'ok',
      health: { status: 'ok', database: 'ok' },
    });
  });

  it('is degraded for a 503 HealthResponse', async () => {
    const response = Response.json(
      { status: 'degraded', database: 'unavailable' },
      { status: 503 },
    );

    expect(await stateFor(response)).toMatchObject({ kind: 'degraded' });
  });

  it('reports a 2xx non-JSON body as an HTTP error, not a network error (slice 000 debt)', async () => {
    const response = new Response('<html>proxy</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });

    expect(await stateFor(response)).toMatchObject({ kind: 'error', reason: 'http' });
  });

  it('reports malformed JSON as an HTTP error', async () => {
    const response = new Response('{"status":', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

    expect(await stateFor(response)).toMatchObject({ kind: 'error', reason: 'http' });
  });

  it('reports a proxy 502 as an HTTP error', async () => {
    expect(await stateFor(new Response(null, { status: 502 }))).toEqual({
      kind: 'error',
      reason: 'http',
      url: URL,
      message: 'HTTP 502',
    });
  });

  it('reports an unreachable API as a network error', async () => {
    expect(await stateFor(new TypeError('Network request failed'))).toMatchObject({
      kind: 'error',
      reason: 'network',
    });
  });

  it('reports a timeout as a network error with message timeout', async () => {
    expect(await stateFor(new DOMException('aborted', 'AbortError'))).toMatchObject({
      kind: 'error',
      reason: 'network',
      message: 'timeout',
    });
  });
});
