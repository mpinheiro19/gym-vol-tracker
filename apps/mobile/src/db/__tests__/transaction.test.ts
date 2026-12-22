import { runTransaction } from '../transaction';
import { createTestDriver } from './nodeDriver';

test('a failing ROLLBACK rethrows the original error, and the queue goes on', async () => {
  const db = createTestDriver();
  const original = new Error('original');
  db.failNext('ROLLBACK');

  await expect(
    db.transaction(async () => {
      throw original;
    }),
  ).rejects.toBe(original);

  await expect(db.first('SELECT 1 AS one')).resolves.toEqual({ one: 1 });
  db.close();
});

test('a failure rolls back and rethrows the error of the task', async () => {
  const calls: string[] = [];
  const control = {
    begin: async () => void calls.push('begin'),
    commit: async () => void calls.push('commit'),
    rollback: async () => void calls.push('rollback'),
  };
  const boom = new Error('boom');

  await expect(
    runTransaction(control, async () => {
      throw boom;
    }),
  ).rejects.toBe(boom);
  expect(calls).toEqual(['begin', 'rollback']);

  calls.length = 0;
  await expect(runTransaction(control, async () => 'ok')).resolves.toBe('ok');
  expect(calls).toEqual(['begin', 'commit']);
});

test('a failing COMMIT rolls back and throws the COMMIT error', async () => {
  const db = createTestDriver();
  await db.exec('CREATE TABLE t (a)');
  db.failNext('COMMIT');

  await expect(db.transaction((tx) => tx.run('INSERT INTO t VALUES (1)'))).rejects.toThrow(
    'forced failure: COMMIT',
  );

  expect(await db.all('SELECT * FROM t')).toEqual([]);
  db.close();
});
