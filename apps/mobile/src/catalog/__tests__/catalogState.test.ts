import { statusAfterFailure, statusFromCache, statusWhileLoading } from '../catalogState';

test('the cache shows the list at once', () => {
  expect(statusFromCache(true)).toEqual({ kind: 'loaded' });
  expect(statusFromCache(false)).toEqual({ kind: 'idle' });
});

test('a refresh keeps the list on the screen', () => {
  expect(statusWhileLoading(true)).toEqual({ kind: 'loaded' });
  expect(statusWhileLoading(false)).toEqual({ kind: 'loading' });
});

test('offline with a cache is not an error; without one it is', () => {
  expect(statusAfterFailure(true, 'sem rede')).toEqual({ kind: 'loaded' });
  expect(statusAfterFailure(false, 'sem rede')).toEqual({ kind: 'error', message: 'sem rede' });
});
