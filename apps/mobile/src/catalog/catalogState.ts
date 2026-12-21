export type CatalogStatus =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'loaded' } | { kind: 'error'; message: string };

/** Status shown from the device cache, before the API answers. */
export function statusFromCache(hasCache: boolean): CatalogStatus {
  return hasCache ? { kind: 'loaded' } : { kind: 'idle' };
}

/** Status while a request runs: a list already on the screen stays there. */
export function statusWhileLoading(hasData: boolean): CatalogStatus {
  return hasData ? { kind: 'loaded' } : { kind: 'loading' };
}

/** After a failed request: with the cache there is nothing to show (offline is normal). */
export function statusAfterFailure(hasData: boolean, message: string): CatalogStatus {
  return hasData ? { kind: 'loaded' } : { kind: 'error', message };
}
