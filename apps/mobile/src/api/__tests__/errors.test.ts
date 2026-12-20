import { createApiClient } from '@gymvol/api-client';

import {
  classifyError,
  HttpStatusError,
  rejectNonJsonResponses,
  UnexpectedResponseError,
} from '../errors';

function clientAnswering(response: Response) {
  return createApiClient('http://api.test', {
    fetch: async () => response,
    middleware: [rejectNonJsonResponses],
  });
}

describe('rejectNonJsonResponses', () => {
  it('turns a 2xx HTML page into an UnexpectedResponseError', async () => {
    const client = clientAnswering(
      new Response('<html>portal</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    );

    const failure = client.GET('/health');

    await expect(failure).rejects.toBeInstanceOf(UnexpectedResponseError);
    await expect(failure).rejects.toMatchObject({ status: 200 });
  });

  it('lets JSON responses through', async () => {
    const client = clientAnswering(Response.json({ status: 'ok', database: 'ok' }));

    const result = await client.GET('/health');

    expect(result.data).toEqual({ status: 'ok', database: 'ok' });
  });

  it('lets 204 and non-2xx responses through', async () => {
    const noContent = await clientAnswering(new Response(null, { status: 204 })).POST(
      '/auth/logout',
      { body: { refresh_token: 'x' } },
    );
    const badGateway = await clientAnswering(
      new Response('bad gateway', { status: 502, headers: { 'content-type': 'text/plain' } }),
    ).GET('/health');

    expect(noContent.response.status).toBe(204);
    expect(badGateway.response.status).toBe(502);
  });
});

describe('classifyError', () => {
  it('classifies unexpected bodies as http', () => {
    expect(classifyError(new UnexpectedResponseError(200))).toBe('http');
    expect(classifyError(new SyntaxError('Unexpected token <'))).toBe('http');
  });

  it('classifies an error status (e.g. a 5xx during token renewal) as http', () => {
    // QA round 1, finding 2: it used to show as "could not connect".
    expect(classifyError(new HttpStatusError(503))).toBe('http');
  });

  it('classifies aborts as timeout', () => {
    expect(classifyError(new DOMException('aborted', 'AbortError'))).toBe('timeout');
  });

  it('classifies everything else as network', () => {
    expect(classifyError(new TypeError('Network request failed'))).toBe('network');
  });
});
