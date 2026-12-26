import { ownerVerdict } from '../ownerCheck';

test('the first user claims the device', () => {
  expect(ownerVerdict(null, '1', false)).toBe('claim');
  // Data from before the owner was recorded (an update from slice 003 opened offline).
  expect(ownerVerdict(null, '1', true)).toBe('claim');
});

test('the same user goes on', () => {
  expect(ownerVerdict('1', '1', true)).toBe('match');
});

test('another user is blocked only if there are local data', () => {
  expect(ownerVerdict('1', '2', true)).toBe('foreign');
  expect(ownerVerdict('1', '2', false)).toBe('claim');
});
