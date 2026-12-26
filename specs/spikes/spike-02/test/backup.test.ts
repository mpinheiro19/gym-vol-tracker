import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import type { Migration } from '../../../../apps/mobile/src/db/migrations.ts';
import {
  BackupError,
  type BackupErrorCode,
  dump,
  exportBackup,
  importBackup,
  readBackup,
} from '../src/backup.ts';
import { openFile } from '../src/nodeDriver.ts';
import { LOCAL_MIGRATIONS } from '../src/schema.ts';
import { emptyDatabase, newPath, random, syntheticHistory } from './support.ts';

const NOW = new Date('2026-12-26T12:00:00.000Z');

async function filled(years = 0.1, path = newPath()) {
  const db = await emptyDatabase(path);
  await syntheticHistory(db, years, NOW);
  await db.run("INSERT INTO deload_weeks VALUES ('2026-11-30')");
  return db;
}

const refused = (code: BackupErrorCode) => (error: unknown) =>
  error instanceof BackupError && error.code === code;

/** A valid container around any content, to get past the checksum. */
function wrap(data: Uint8Array, info: object, container = 1): Uint8Array {
  const body = Buffer.concat([Buffer.from(`${JSON.stringify(info)}\n`), data]);
  const hash = createHash('sha256').update(body).digest('hex');
  return Buffer.concat([Buffer.from(`GYMVOL${container} ${hash}\n`), body]);
}

test('export, erase, import: everything is back', async () => {
  const db = await filled();
  const before = await dump(db);
  const file = await exportBackup(db, newPath('export'), NOW);
  assert.deepEqual(await dump(db), before, 'the export changes nothing');
  assert.equal(before.sets!.length > 500 && before.deload_weeks!.length, 1);

  const other = await emptyDatabase();
  const info = await importBackup(other, file, newPath('staged'), LOCAL_MIGRATIONS);
  assert.deepEqual(await dump(other), before);
  assert.equal(info.sets, before.sets!.length);
  // The new file is a backup of the same content.
  const again = await exportBackup(other, newPath('export'), NOW);
  await importBackup(db, again, newPath('staged'), LOCAL_MIGRATIONS);
  assert.deepEqual(await dump(db), before);
});

test('import replaces what was there, and the copy made before it undoes it', async () => {
  const [db, other] = [await filled(), await filled(0.05)];
  const [mine, theirs] = [await dump(db), await dump(other)];
  const undo = await exportBackup(db, newPath('export'), NOW);
  const file = await exportBackup(other, newPath('export'), NOW);
  await importBackup(db, file, newPath('staged'), LOCAL_MIGRATIONS);
  assert.deepEqual(await dump(db), theirs);
  await importBackup(db, undo, newPath('staged'), LOCAL_MIGRATIONS);
  assert.deepEqual(await dump(db), mine);
});

test('damaged files are refused and nothing changes', async () => {
  const db = await filled();
  const before = await dump(db);
  const file = await exportBackup(db, newPath('export'), NOW);
  const next = random(1);
  const attempt = (bytes: Uint8Array) =>
    importBackup(db, bytes, newPath('staged'), LOCAL_MIGRATIONS);

  for (const bytes of [new Uint8Array(), Buffer.from('%PDF-1.7\n...'), readBackup(file).data]) {
    await assert.rejects(attempt(bytes), refused('not_a_backup'));
  }
  for (let n = 0; n < 300; n++) {
    const cut = file.subarray(0, Math.floor(next() * file.length));
    await assert.rejects(attempt(cut), BackupError);
    const flipped = Uint8Array.from(file);
    const position = Math.floor(next() * file.length);
    flipped[position]! ^= 1 << Math.floor(next() * 8);
    await assert.rejects(attempt(flipped), BackupError, `bit flipped at ${position}`);
  }
  assert.deepEqual(await dump(db), before);
});

test('SQLite alone misses much of the damage: the checksum is needed', async () => {
  const db = await filled();
  const { data } = readBackup(await exportBackup(db, newPath('export'), NOW));
  const next = random(2);
  let unnoticed = 0;
  for (let n = 0; n < 200; n++) {
    const flipped = Uint8Array.from(data);
    flipped[Math.floor(next() * data.length)]! ^= 1 << Math.floor(next() * 8);
    const path = newPath('flipped');
    writeFileSync(path, flipped);
    try {
      const damaged = openFile(path);
      const row = await damaged.first<{ integrity_check: string }>('PRAGMA integrity_check');
      if (row?.integrity_check === 'ok') unnoticed++;
      damaged.close();
    } catch {
      // Could not even be opened.
    }
    rmSync(path, { force: true });
  }
  console.log(`integrity_check passed ${unnoticed} of 200 files with one flipped bit`);
  assert.ok(unnoticed > 0);
});

const NEXT: Migration = {
  version: 2,
  sql: `ALTER TABLE sets ADD COLUMN rir INTEGER;
        CREATE TABLE routines (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
        INSERT INTO routines (name) VALUES ('from the migration');`,
};

test('an old backup is migrated; a newer one is refused', async () => {
  const old = await filled();
  const before = await dump(old);
  const oldFile = await exportBackup(old, newPath('export'), NOW);

  const updated = await emptyDatabase();
  const { migrate } = await import('../../../../apps/mobile/src/db/migrations.ts');
  await migrate(updated, [...LOCAL_MIGRATIONS, NEXT]);
  await importBackup(updated, oldFile, newPath('staged'), [...LOCAL_MIGRATIONS, NEXT]);
  const after = await dump(updated);
  assert.deepEqual(after.routines, [{ id: 1, name: 'from the migration' }]);
  assert.deepEqual(
    after.sets,
    before.sets!.map((set) => ({ ...(set as object), rir: null })),
  );

  const newFile = await exportBackup(updated, newPath('export'), NOW);
  await assert.rejects(
    importBackup(old, newFile, newPath('staged'), LOCAL_MIGRATIONS),
    refused('newer_version'),
  );
  const { info, data } = readBackup(oldFile);
  await assert.rejects(
    importBackup(old, wrap(data, info, 2), newPath('staged'), LOCAL_MIGRATIONS),
    refused('newer_version'),
  );
  assert.deepEqual(await dump(old), before);
});

test('a well-formed file with broken content is refused', async () => {
  const db = await filled();
  const before = await dump(db);
  const { info, data } = readBackup(await exportBackup(db, newPath('export'), NOW));
  const orphan = newPath('orphan');
  writeFileSync(orphan, data);
  const broken = openFile(orphan);
  await broken.exec("PRAGMA foreign_keys = OFF; DELETE FROM exercises WHERE slug = 'exercise_3'");
  const file = await exportBackup(broken, newPath('export'), NOW);
  broken.close();
  for (const bytes of [file, wrap(data, { ...info, sets: info.sets + 1 })]) {
    await assert.rejects(
      importBackup(db, bytes, newPath('staged'), LOCAL_MIGRATIONS),
      refused('corrupted'),
    );
  }
  assert.deepEqual(await dump(db), before);
});

test('killed in the middle of an import: all of the old data or all of the new', async () => {
  const other = await filled(5);
  const newer = await dump(other);
  const backup = newPath('backup');
  writeFileSync(backup, await exportBackup(other, newPath('export'), NOW));
  const outcomes = { old: 0, new: 0 };
  for (let n = 0; n < 12; n++) {
    const path = newPath('killed');
    const db = await filled(2, path);
    const older = await dump(db);
    db.close();
    const child = spawn(
      process.execPath,
      ['--no-warnings', fileURLToPath(new URL('./importChild.ts', import.meta.url)), path, backup],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const exited = new Promise((resolve) => child.once('exit', resolve));
    // The child says when the copy into the live database starts.
    await new Promise((resolve) => child.stdout.once('data', resolve));
    await new Promise((resolve) => setTimeout(resolve, n * 25));
    child.kill('SIGKILL');
    await exited;
    const reopened = openFile(path);
    const found = await dump(reopened);
    const which = found.sets!.length === older.sets!.length ? 'old' : 'new';
    assert.deepEqual(found, which === 'old' ? older : newer);
    outcomes[which]++;
    reopened.close();
  }
  console.log('after a kill:', outcomes);
  assert.ok(outcomes.old > 0);
});
