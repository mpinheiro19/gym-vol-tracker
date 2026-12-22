import type { LocalSet, ServerSet } from '../../local/types';
import { mergeDecision } from '../merge';

const T = '2026-12-20T12:00:00.000Z';
const LATER = '2026-12-20T12:01:00.000Z';

function local(fields: Partial<LocalSet>): LocalSet {
  return {
    client_id: 'a',
    server_id: null,
    pushed: false,
    exercise_id: 1,
    exercise_name: 'Supino',
    load_type: 'external',
    exercise_is_active: true,
    weight_kg: 60,
    reps: 10,
    is_warmup: false,
    notes: null,
    performed_at: T,
    updated_at: T,
    deleted_at: null,
    server_updated_at: null,
    effective_load_kg: null,
    sync_state: 'pending',
    error_code: null,
    ...fields,
  };
}

function server(fields: Partial<ServerSet>): ServerSet {
  return {
    id: 7,
    client_id: 'a',
    exercise: { id: 1, name: 'Supino', load_type: 'external', is_active: true },
    weight_kg: 60,
    effective_load_kg: 60,
    reps: 10,
    is_warmup: false,
    notes: null,
    performed_at: T,
    // The server writes dates without milliseconds: compared as instants, not as text.
    updated_at: '2026-12-20T12:00:00Z',
    deleted_at: null,
    server_updated_at: T,
    ...fields,
  };
}

test('a set the device does not have is inserted', () => {
  expect(mergeDecision(null, server({}))).toBe('insert');
});

test('a synced copy is always replaced by the server', () => {
  expect(mergeDecision(local({ sync_state: 'synced', updated_at: LATER }), server({}))).toBe(
    'replace',
  );
});

test('a newer pending change is kept', () => {
  expect(mergeDecision(local({ updated_at: LATER }), server({}))).toBe('keepLocal');
  expect(mergeDecision(local({ updated_at: LATER, sync_state: 'error' }), server({}))).toBe(
    'keepLocal',
  );
});

test('the server wins over a pending change of the same version or older', () => {
  // Same version: the push got through but its answer was lost.
  expect(mergeDecision(local({}), server({}))).toBe('replace');
  expect(mergeDecision(local({}), server({ updated_at: LATER }))).toBe('replace');
});

test('a tombstone from the server follows the same rule', () => {
  const tombstone = server({ updated_at: LATER, deleted_at: LATER });

  expect(mergeDecision(local({ sync_state: 'synced' }), tombstone)).toBe('replace');
  expect(mergeDecision(local({}), tombstone)).toBe('replace');
});
