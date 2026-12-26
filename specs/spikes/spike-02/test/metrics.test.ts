/** The device answers what the backend answered, for the histories of tools/make_cases.py. */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { importBackup } from '../src/backup.ts';
import { type Bounds, deloadWeeks, effectiveLoadKg, weekMetrics } from '../src/metrics.ts';
import { LOCAL_MIGRATIONS } from '../src/schema.ts';
import { midnight, weekBounds } from '../src/zone.ts';
import { emptyDatabase, newPath } from './support.ts';

const CASES = process.env.CASES ?? '';
const lines = (name: string) =>
  readFileSync(join(CASES, name), 'utf8')
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));

if (!existsSync(join(CASES, 'cases.jsonl'))) {
  throw new Error('set CASES to the folder written by tools/make_cases.py');
}

/** Deliberate mistakes: the comparison has to notice them, or it proves nothing. */
const MUTANTS: Record<string, Bounds> = {
  'weeks of 168 hours': (week, zone) => {
    const [start] = weekBounds(week, zone);
    return [start, start + 168 * 3_600_000];
  },
  'weeks in UTC': (week) => weekBounds(week, 'UTC'),
  'one ms late': (week, zone) => {
    const [start, end] = weekBounds(week, zone);
    return [start + 1, end + 1];
  },
};

test('imported histories give the same data and the same answers', async () => {
  const seen: Record<string, number> = {};
  const add = (key: string, n = 1) => (seen[key] = (seen[key] ?? 0) + n);
  const differences: string[] = [];

  for (const expected of lines('cases.jsonl')) {
    const db = await emptyDatabase();
    const file = readFileSync(join(CASES, `case-${expected.case}.gymvol`));
    await importBackup(db, file, newPath('staged'), LOCAL_MIGRATIONS);
    const compare = (what: string, actual: unknown, wanted: unknown) => {
      add('comparisons');
      if (!isDeepStrictEqual(actual, wanted)) differences.push(`case ${expected.case}: ${what}`);
    };

    const { id: _, ...profile } =
      (await db.first<Record<string, unknown>>('SELECT * FROM profile'))!;
    compare('profile', profile, expected.profile);
    const sets = (
      await db.all<Record<string, unknown>>(
        `SELECT s.client_id, s.exercise_slug AS exercise, e.load_type, s.weight_kg, s.reps,
           s.is_warmup, s.notes, s.performed_at, s.updated_at, s.deleted_at
         FROM sets s JOIN exercises e ON e.slug = s.exercise_slug ORDER BY s.client_id`,
      )
    ).map((row) => ({ ...row, is_warmup: row.is_warmup === 1 }));
    compare(
      'sets',
      sets.map(({ load_type: _type, ...row }: Record<string, unknown>) => row),
      expected.sets,
    );
    add('sets', sets.length);
    compare('deload weeks', await deloadWeeks(db, Date.parse(expected.now)), expected.deloads);

    const byId = new Map(sets.map((set: Record<string, unknown>) => [set.client_id, set]));
    for (const { day, week, loads } of expected.queries) {
      compare(`week of ${day}`, await weekMetrics(db, day), week);
      for (const [id, load] of Object.entries(loads)) {
        const set = byId.get(id) as { load_type: string; weight_kg: number };
        compare(
          `load of ${id}`,
          effectiveLoadKg(set.load_type, set.weight_kg, profile.weight_kg as number),
          load,
        );
      }
      for (const [name, bounds] of Object.entries(MUTANTS)) {
        add(`caught: ${name}`, isDeepStrictEqual(await weekMetrics(db, day, bounds), week) ? 0 : 1);
      }
      add('weeks');
      if (week.current_week.is_deload) add('current week is deload');
      for (const { trend } of [...week.muscles, ...week.exercises]) {
        add(trend.status);
        const limit = expected.profile.trend_threshold_percent;
        if (Math.abs(trend.change_percent) === limit && trend.status !== 'stable') {
          add('exactly at the threshold, or up to 0.1 past it');
        }
        if (trend.status === 'stable' && Math.abs(trend.change_percent) >= limit - 0.1) {
          add('stable, less than 0.1 short of the threshold');
        }
        if (trend.status === 'progressing' && trend.change_percent === null) add('from zero');
      }
      add('alerts', week.attention.muscles.length + week.attention.exercises.length);
    }
    db.close();
  }

  console.log(seen);
  assert.deepEqual(differences, []);
  for (const name of Object.keys(MUTANTS)) assert.ok(seen[`caught: ${name}`], `missed: ${name}`);
});

/**
 * tzdata 2026f (27/10/2026) cancelled the clock change of 01/11/2026 in Cuba. The two sides use
 * the data of their own system, so with different versions only these days may differ.
 */
const tzdataChange = (zone: string, day: string) =>
  ['America/Havana', 'Cuba'].includes(zone) && day > '2026-11-01' && day <= '2027-03-14';

test('midnight is the same as zoneinfo in every zone the profile accepts', () => {
  let days = 0;
  let tzdata = 0;
  const differences: Record<string, string[]> = {};
  const unknown: string[] = [];
  for (const { zone, midnights } of lines('midnights.jsonl')) {
    try {
      midnight('2026-01-01', zone);
    } catch {
      unknown.push(zone);
      continue;
    }
    for (const [day, seconds] of Object.entries(midnights)) {
      days++;
      if (midnight(day, zone) === (seconds as number) * 1000) continue;
      if (tzdataChange(zone, day)) tzdata++;
      else (differences[zone] ??= []).push(day);
    }
  }
  console.log({ days, 'different tzdata': tzdata, unknown, tz: process.versions.tz });
  assert.deepEqual([differences, unknown], [{}, []]);
});

test('loads of 0.01 kg steps survive REAL columns', async () => {
  const db = await emptyDatabase();
  const row = await db.first<{ wrong: number; tried: number }>(
    `WITH RECURSIVE n (cents) AS (SELECT -40000 UNION ALL SELECT cents + 1 FROM n WHERE cents < 100000)
     SELECT SUM(CAST(ROUND(cents / 100.0 * 100) AS INTEGER) <> cents) AS wrong, COUNT(*) AS tried
     FROM n`,
  );
  assert.deepEqual(row, { wrong: 0, tried: 140_001 });
  db.close();
});
