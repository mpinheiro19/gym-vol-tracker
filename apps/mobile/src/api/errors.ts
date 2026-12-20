import type { Middleware } from '@gymvol/api-client';

export type ErrorKind = 'http' | 'network' | 'timeout';

/** A 2xx answer that is not JSON, e.g. an HTML page from a proxy or captive portal. */
export class UnexpectedResponseError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status} (not a JSON response)`);
    this.name = 'UnexpectedResponseError';
  }
}

/** The API answered with an error status where the caller cannot return the response itself. */
export class HttpStatusError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
    this.name = 'HttpStatusError';
  }
}

function hasBody(response: Response): boolean {
  return response.status !== 204 && response.headers.get('content-length') !== '0';
}

/** openapi-fetch middleware: refuse 2xx bodies that are not JSON before they are parsed. */
export const rejectNonJsonResponses: Middleware = {
  onResponse({ response }) {
    if (!response) {
      return undefined;
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (response.ok && hasBody(response) && !contentType.includes('json')) {
      throw new UnexpectedResponseError(response.status);
    }
    return undefined;
  },
};

function isAbort(err: unknown): boolean {
  // DOMException is not always an Error subclass (it depends on the runtime), so check the name.
  const name = typeof err === 'object' && err !== null ? (err as { name?: unknown }).name : null;
  return name === 'AbortError' || name === 'TimeoutError';
}

/** Tell "the server answered something unexpected" apart from "the server was not reached". */
export function classifyError(err: unknown): ErrorKind {
  if (
    err instanceof UnexpectedResponseError ||
    err instanceof HttpStatusError ||
    err instanceof SyntaxError
  ) {
    return 'http';
  }
  if (isAbort(err)) {
    return 'timeout';
  }
  return 'network';
}
