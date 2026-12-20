import type { OutboxEntry } from '../../local/types';
import { interpretPush } from '../pushResult';

function entries(count: number): OutboxEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    seq: i + 1,
    client_id: `c${i}`,
    payload: {} as OutboxEntry['payload'],
    updated_at: 't',
    attempts: 0,
    last_error: null,
    rejected_code: null,
  }));
}

const batch = entries(3);

test('applied and ignored both mean synced', () => {
  const decision = interpretPush(batch, {
    kind: 'ok',
    results: [
      { client_id: 'c0', status: 'applied' },
      { client_id: 'c1', status: 'ignored' },
      { client_id: 'c2', status: 'applied' },
    ],
  });

  expect(decision).toEqual({ kind: 'synced', entries: batch });
});

test('an answer that covers no item is a failure', () => {
  expect(interpretPush(batch, { kind: 'ok', results: [] })).toEqual({
    kind: 'retry',
    message: 'empty push answer',
  });
});

test('422: the items named by loc are refused with their first code', () => {
  const body = {
    detail: [
      { type: 'negative_external_load', loc: ['body', 'sets', 2, 'weight_kg'] },
      { type: 'greater_than_equal', loc: ['body', 'sets', 2, 'reps'] },
      { type: 'updated_at_in_future', loc: ['body', 'sets', 0, 'updated_at'] },
    ],
  };

  expect(interpretPush(batch, { kind: 'invalid', body })).toEqual({
    kind: 'rejected',
    rejected: [
      { entry: batch[2], code: 'negative_external_load' },
      { entry: batch[0], code: 'updated_at_in_future' },
    ],
  });
});

test('422 without an item index, or with an index out of the batch, is a failure', () => {
  for (const loc of [
    ['body', 'sets'],
    ['body', 'sets', 9, 'reps'],
    ['query', 'x'],
  ]) {
    expect(
      interpretPush(batch, { kind: 'invalid', body: { detail: [{ type: 'x', loc }] } }),
    ).toEqual({ kind: 'retry', message: 'push refused without an item' });
  }
  expect(interpretPush(batch, { kind: 'invalid', body: 'not json' }).kind).toBe('retry');
});

test('409: bisect a batch, refuse a single item', () => {
  expect(interpretPush(batch, { kind: 'conflict' })).toEqual({ kind: 'bisect' });
  expect(interpretPush(entries(1), { kind: 'conflict' })).toEqual({
    kind: 'rejected',
    rejected: [{ entry: entries(1)[0], code: 'client_id_conflict' }],
  });
});

test('401 stops, a failure retries', () => {
  expect(interpretPush(batch, { kind: 'unauthorized' })).toEqual({ kind: 'stop' });
  expect(interpretPush(batch, { kind: 'failed', message: 'timeout' })).toEqual({
    kind: 'retry',
    message: 'timeout',
  });
});
