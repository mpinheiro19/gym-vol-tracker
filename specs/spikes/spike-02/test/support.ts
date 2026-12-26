import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { migrate } from '../../../../apps/mobile/src/db/migrations.ts';
import { type FileDriver, openFile } from '../src/nodeDriver.ts';
import { LOCAL_MIGRATIONS } from '../src/schema.ts';

export const folder = mkdtempSync(join(tmpdir(), 'gymvol-spike2-'));
process.on('exit', () => rmSync(folder, { recursive: true, force: true }));

let count = 0;
export const newPath = (name = 'live') => join(folder, `${name}-${count++}.db`);

export async function emptyDatabase(path = newPath()): Promise<FileDriver> {
  const db = openFile(path);
  await migrate(db, LOCAL_MIGRATIONS);
  return db;
}

/** Small deterministic generator (mulberry32). */
export function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `years` of 5 workouts a week with 25 sets each, ending on `end`. */
export async function syntheticHistory(db: FileDriver, years: number, end: Date): Promise<number> {
  const next = random(7);
  const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)]!;
  const exercises = Array.from({ length: 61 }, (_, n) => `exercise_${n}`);
  const muscles = Array.from({ length: 13 }, (_, n) => `muscle_${n}`);
  let sets = 0;
  await db.transaction(async (tx) => {
    await tx.run(
      "INSERT INTO profile VALUES (1, 'Dono', 82.35, 178, '1990-02-28', 'America/Sao_Paulo', 5)",
    );
    for (const [n, slug] of muscles.entries()) {
      await tx.run('INSERT INTO muscle_groups VALUES (?, ?, ?)', [slug, slug, n]);
    }
    for (const [n, slug] of exercises.entries()) {
      const type = n % 5 ? 'external' : 'bodyweight';
      await tx.run('INSERT INTO exercises VALUES (?, ?, ?, 1)', [slug, `Nome ${slug}`, type]);
      for (const [k, share] of [1, 0.5, 0.5].entries()) {
        await tx.run('INSERT INTO exercise_muscles VALUES (?, ?, ?, ?)', [
          slug,
          muscles[(n + k * 4) % 13]!,
          k ? 'secondary' : 'primary',
          share,
        ]);
      }
    }
    for (let day = 0; day < years * 365; day++) {
      const date = new Date(end.getTime() - day * 86_400_000);
      if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue;
      const today = Array.from({ length: 7 }, () => pick(exercises));
      for (let n = 0; n < 25; n++) {
        const at = new Date(date.getTime() - n * 150_000).toISOString();
        await tx.run('INSERT INTO sets VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
          crypto.randomUUID(),
          today[Math.floor(n / 4)]!,
          Math.round(next() * 400) / 4,
          5 + Math.floor(next() * 10),
          n % 8 ? 0 : 1,
          next() < 0.05 ? 'uma nota curta' : null,
          at,
          at,
          next() < 0.02 ? at : null,
        ]);
        sets++;
      }
    }
  });
  return sets;
}
