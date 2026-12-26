/** GET /metrics/week, GET /deload-weeks and the effective load, computed on the device. */

import { foldText } from '../../../../apps/mobile/src/catalog/search.ts';
import type { SqlExecutor } from '../../../../apps/mobile/src/db/driver.ts';
import { classify, type Classified, type Trend, WINDOW_WEEKS } from './trend.ts';
import { addDays, localDay, weekBounds, weekStart } from './zone.ts';

// Loads have at most 2 decimals and so do contributions, so sums are kept in whole hundredths.
// REAL columns are rounded to them before any arithmetic.
const CENTS = 100;
const cents = (column: string) => `CAST(ROUND(${column} * ${CENTS}) AS INTEGER)`;

interface Profile {
  weight_kg: number;
  timezone: string;
  trend_threshold_percent: number;
}

/** Whole numbers: `sets` and `tonnage` in the units of the item (see Scales). */
interface Totals {
  sets: number;
  tonnage: number;
}
interface Scales {
  sets: number;
  tonnage: number;
}
const EXERCISE: Scales = { sets: 1, tonnage: CENTS };
const MUSCLE: Scales = { sets: CENTS, tonnage: CENTS * CENTS };
const NO_SETS: Totals = { sets: 0, tonnage: 0 };

/** Week -> item slug -> totals. */
type Weekly = Map<string, Map<string, Totals>>;

interface Contribution {
  exercise: string;
  muscle: string;
  contribution: number;
}

export async function readProfile(db: SqlExecutor): Promise<Profile> {
  const profile = await db.first<Profile>(
    'SELECT weight_kg, timezone, trend_threshold_percent FROM profile',
  );
  if (!profile) throw new Error('no profile');
  return profile;
}

export function effectiveLoadKg(loadType: string, weightKg: number, bodyKg: number): number {
  if (loadType === 'external') return weightKg;
  return Math.max(Math.round(bodyKg * CENTS) + Math.round(weightKg * CENTS), 0) / CENTS;
}

export type Bounds = typeof weekBounds;

export async function exerciseTotals(
  db: SqlExecutor,
  profile: Profile,
  weeks: string[],
  bounds: Bounds = weekBounds,
): Promise<Weekly> {
  const params = weeks.flatMap((week) => [
    week,
    ...bounds(week, profile.timezone).map((instant) => new Date(instant).toISOString()),
  ]);
  const rows = await db.all<{ week: string; exercise: string } & Totals>(
    `WITH weeks (week, start_at, end_at) AS (VALUES ${weeks.map(() => '(?, ?, ?)').join(', ')})
     SELECT w.week, s.exercise_slug AS exercise, COUNT(*) AS sets,
       SUM(s.reps * CASE e.load_type
         WHEN 'external' THEN ${cents('s.weight_kg')}
         ELSE MAX(? + ${cents('s.weight_kg')}, 0) END) AS tonnage
     FROM weeks w
     CROSS JOIN sets s ON s.performed_at >= w.start_at AND s.performed_at < w.end_at
     JOIN exercises e ON e.slug = s.exercise_slug
     WHERE s.deleted_at IS NULL AND s.is_warmup = 0
     GROUP BY w.week, s.exercise_slug`,
    [...params, Math.round(profile.weight_kg * CENTS)],
  );
  const totals: Weekly = new Map(weeks.map((week) => [week, new Map()]));
  for (const { week, exercise, sets, tonnage } of rows) {
    totals.get(week)!.set(exercise, { sets, tonnage });
  }
  return totals;
}

export function muscleTotals(byExercise: Weekly, contributions: Contribution[]): Weekly {
  const totals: Weekly = new Map();
  for (const [week, exercises] of byExercise) {
    const muscles = new Map<string, Totals>();
    for (const { exercise, muscle, contribution } of contributions) {
      const done = exercises.get(exercise);
      if (!done) continue;
      const sum = muscles.get(muscle) ?? NO_SETS;
      muscles.set(muscle, {
        sets: sum.sets + done.sets * contribution,
        tonnage: sum.tonnage + done.tonnage * contribution,
      });
    }
    totals.set(week, muscles);
  }
  return totals;
}

/** The most recent non-deload weeks before `before`, newest first, down to `first`. */
function trendWindow(before: string, first: string | undefined, deload: Set<string>): string[] {
  const window: string[] = [];
  if (first === undefined) return window;
  let week = before;
  while (window.length < WINDOW_WEEKS && week > first) {
    week = addDays(week, -7);
    if (!deload.has(week)) window.push(week);
  }
  return window;
}

interface Item {
  slug: string;
  name: string;
}

function byName(a: Item, b: Item): number {
  const [x, y] = [foldText(a.name), foldText(b.name)];
  return x < y ? -1 : x > y ? 1 : 0;
}

type Ranked = Item & Classified;

/** What is regressing, largest decrease first. */
function attention(items: Ranked[]): (Item & { trend: Trend })[] {
  return items
    .filter((item) => item.trend.status === 'regressing')
    .sort((a, b) => {
      // Denominators are positive: cross-multiplying compares the exact fractions.
      const difference = a.change!.num * b.change!.den - b.change!.num * a.change!.den;
      return difference < 0n ? -1 : difference > 0n ? 1 : byName(a, b);
    })
    .map(({ slug, name, trend }) => ({ slug, name, trend }));
}

const minDay = (days: Iterable<string>) => {
  let min: string | undefined;
  for (const day of days) if (min === undefined || day < min) min = day;
  return min;
};

export async function weekMetrics(db: SqlExecutor, day: string, bounds: Bounds = weekBounds) {
  const profile = await readProfile(db);
  const { timezone, trend_threshold_percent: threshold } = profile;
  const current = weekStart(day);
  const previous = addDays(current, -7);
  const deload = new Set(
    (await db.all<{ week_start: string }>('SELECT week_start FROM deload_weeks')).map(
      (row) => row.week_start,
    ),
  );
  const contributions = await db.all<Contribution>(
    `SELECT exercise_slug AS exercise, muscle_slug AS muscle,
       ${cents('contribution')} AS contribution FROM exercise_muscles`,
  );

  const firstExercise = new Map(
    (
      await db.all<{ exercise: string; first: string }>(
        `SELECT exercise_slug AS exercise, MIN(performed_at) AS first FROM sets
         WHERE deleted_at IS NULL AND is_warmup = 0 GROUP BY exercise_slug`,
      )
    ).map((row) => [row.exercise, weekStart(localDay(Date.parse(row.first), timezone))]),
  );
  const firstMuscle = new Map<string, string>();
  for (const { exercise, muscle } of contributions) {
    const first = firstExercise.get(exercise);
    if (first === undefined) continue;
    firstMuscle.set(muscle, minDay([first, firstMuscle.get(muscle) ?? first])!);
  }

  const window = trendWindow(current, minDay(firstExercise.values()), deload);
  const byExercise = await exerciseTotals(
    db,
    profile,
    [...new Set([current, previous, ...window])],
    bounds,
  );
  const byMuscle = muscleTotals(byExercise, contributions);

  function row(item: Item, weekly: Weekly, first: string | undefined, scales: Scales) {
    const lens = scales === MUSCLE ? 'sets' : 'tonnage';
    const totals = (week: string) => weekly.get(week)?.get(item.slug) ?? NO_SETS;
    const shown = (week: string) => ({
      sets: totals(week).sets / scales.sets,
      tonnage_kg: totals(week).tonnage / scales.tonnage,
    });
    const values = window
      .filter((week) => first !== undefined && week >= first)
      .map((week) => ({ value: totals(week)[lens], hasSets: totals(week).sets > 0 }));
    return {
      slug: item.slug,
      name: item.name,
      current: shown(current),
      previous: shown(previous),
      ...classify(values, threshold, scales[lens]),
    };
  }
  const output = ({ change: _, ...rest }: ReturnType<typeof row>) => rest;

  const muscles = (
    await db.all<Item>('SELECT slug, name FROM muscle_groups ORDER BY position')
  ).map((item) => row(item, byMuscle, firstMuscle.get(item.slug), MUSCLE));
  const exercises = (await db.all<Item>('SELECT slug, name FROM exercises'))
    .filter((item) => [...byExercise.values()].some((week) => week.has(item.slug)))
    .sort(byName)
    .map((item) => row(item, byExercise, firstExercise.get(item.slug), EXERCISE));

  const week = (start: string) => ({
    start,
    end: addDays(start, 6),
    is_deload: deload.has(start),
  });
  return {
    timezone,
    current_week: week(current),
    previous_week: week(previous),
    muscles: muscles.map(output),
    exercises: exercises.filter((e) => e.current.sets || e.previous.sets).map(output),
    attention: { muscles: attention(muscles), exercises: attention(exercises) },
  };
}

/** The current week and the 12 before it, each with its mark. */
export async function deloadWeeks(db: SqlExecutor, now: number) {
  const { timezone } = await readProfile(db);
  const marked = new Set(
    (await db.all<{ week_start: string }>('SELECT week_start FROM deload_weeks')).map(
      (row) => row.week_start,
    ),
  );
  const current = weekStart(localDay(now, timezone));
  const weeks = Array.from({ length: 13 }, (_, n) => addDays(current, -7 * n)).map((start) => ({
    start,
    end: addDays(start, 6),
    is_deload: marked.has(start),
  }));
  return { timezone, weeks };
}
