/** Time and size with 1, 5 and 10 years of history (5 workouts a week, 25 sets each). */

import { gzipSync } from 'node:zlib';

import { exportBackup, importBackup } from '../src/backup.ts';
import { exerciseTotals, readProfile, weekMetrics } from '../src/metrics.ts';
import { LOCAL_MIGRATIONS } from '../src/schema.ts';
import { addDays, weekStart } from '../src/zone.ts';
import { emptyDatabase, newPath, syntheticHistory } from '../test/support.ts';

const NOW = new Date('2026-12-26T12:00:00.000Z');
const TODAY = '2026-12-26';

/** Median of `runs`, in ms. */
async function time(task: () => Promise<unknown>, runs = 15): Promise<number> {
  const times: number[] = [];
  for (let n = 0; n < runs; n++) {
    const start = performance.now();
    await task();
    times.push(performance.now() - start);
  }
  return Number(times.sort((a, b) => a - b)[Math.floor(runs / 2)]!.toFixed(1));
}

for (const years of [1, 5, 10]) {
  const db = await emptyDatabase();
  const sets = await syntheticHistory(db, years, NOW);
  const profile = await readProfile(db);
  const weeks = (count: number) =>
    Array.from({ length: count }, (_, n) => addDays(weekStart(TODAY), -7 * n));
  const row: Record<string, number> = { years, sets };
  row.week_ms = await time(() => weekMetrics(db, TODAY));
  await db.exec(
    `CREATE INDEX ix_valid ON sets (exercise_slug, performed_at)
     WHERE deleted_at IS NULL AND is_warmup = 0`,
  );
  row.week_with_index_ms = await time(() => weekMetrics(db, TODAY));
  await db.exec('DROP INDEX ix_valid');
  row.chart_52_weeks_ms = await time(() => exerciseTotals(db, profile, weeks(52)));
  row.chart_all_weeks_ms = await time(() => exerciseTotals(db, profile, weeks(years * 52)), 5);
  let file: Uint8Array = new Uint8Array();
  row.export_ms = await time(async () => {
    file = await exportBackup(db, newPath('export'), NOW);
  }, 3);
  const other = await emptyDatabase();
  row.import_ms = await time(() => importBackup(other, file, newPath('in'), LOCAL_MIGRATIONS), 3);
  row.backup_mb = Number((file.length / 1e6).toFixed(1));
  row.backup_gzip_mb = Number((gzipSync(file).length / 1e6).toFixed(1));
  console.log(row);
}
