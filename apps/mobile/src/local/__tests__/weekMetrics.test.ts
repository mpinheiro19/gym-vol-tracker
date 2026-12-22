import { createTestDriver, type TestDriver } from '../../db/__tests__/nodeDriver';
import { migrate } from '../../db/migrations';
import { weekMetrics } from '../../metrics/__tests__/fixtures';
import { hasLocalData } from '../sets';
import { readWeekMetrics, writeWeekMetrics } from '../weekMetrics';

let db: TestDriver;
beforeEach(async () => {
  db = createTestDriver();
  await migrate(db);
});
afterEach(() => db.close());

const NOW = new Date('2026-12-22T22:05:00.000Z');

test('the last answer replaces the previous one', async () => {
  expect(await readWeekMetrics(db, '1')).toBeNull();

  await writeWeekMetrics(db, '1', weekMetrics(1), new Date(0));
  await writeWeekMetrics(db, '1', weekMetrics(2), NOW);

  expect(await readWeekMetrics(db, '1')).toEqual({
    metrics: weekMetrics(2),
    fetchedAt: NOW.getTime(),
  });
});

test('another user never reads it', async () => {
  await writeWeekMetrics(db, '1', weekMetrics(), NOW);

  expect(await readWeekMetrics(db, '2')).toBeNull();
});

test('an unreadable entry counts as no data', async () => {
  await writeWeekMetrics(db, '1', weekMetrics(), NOW);
  for (const metrics of ['{not json', 'null']) {
    await db.run('UPDATE week_metrics SET metrics = ?', [metrics]);
    expect(await readWeekMetrics(db, '1')).toBeNull();
  }
});

test('it does not make the device data belong to someone', async () => {
  await writeWeekMetrics(db, '1', weekMetrics(), NOW);

  expect(await hasLocalData(db)).toBe(false);
});
