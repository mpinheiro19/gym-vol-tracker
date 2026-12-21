import { createSerialQueue } from '../serial';

const tick = () => new Promise<void>((r) => setImmediate(() => r()));

test('tasks run one at a time, in order', async () => {
  const enqueue = createSerialQueue();
  const events: string[] = [];
  const task = (name: string) => async () => {
    events.push(`${name}:start`);
    await tick();
    await tick();
    events.push(`${name}:end`);
    return name;
  };

  const results = await Promise.all([enqueue(task('a')), enqueue(task('b')), enqueue(task('c'))]);

  expect(results).toEqual(['a', 'b', 'c']);
  expect(events).toEqual(['a:start', 'a:end', 'b:start', 'b:end', 'c:start', 'c:end']);
});

test('a failure does not stop the queue', async () => {
  const enqueue = createSerialQueue();

  const failed = enqueue(async () => {
    throw new Error('boom');
  });
  const next = enqueue(async () => 'ok');

  await expect(failed).rejects.toThrow('boom');
  await expect(next).resolves.toBe('ok');
});
