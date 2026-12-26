/**
 * Backup file: "GYMVOL1 <sha256 of the rest>\n", one JSON line (BackupInfo), then the SQLite
 * database as it is. Everything here is plain SQL through the app's SqlDriver, so the same
 * statements run on the device; only reading and writing files and the hash change
 * (expo-file-system, expo-crypto).
 */

import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

import type { SqlDriver, SqlExecutor } from '../../../../apps/mobile/src/db/driver.ts';
import { type Migration, migrate } from '../../../../apps/mobile/src/db/migrations.ts';
import { openFile } from './nodeDriver.ts';

const MAGIC = 'GYMVOL';
const CONTAINER = 1;
const NEWLINE = 10;

export interface BackupInfo {
  schema: number;
  exported_at: string;
  sets: number;
  size: number;
}

export type BackupErrorCode = 'not_a_backup' | 'newer_version' | 'corrupted';

export class BackupError extends Error {
  readonly code: BackupErrorCode;
  constructor(code: BackupErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.code = code;
  }
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

async function schemaVersion(db: SqlExecutor): Promise<number> {
  return (await db.first<{ user_version: number }>('PRAGMA user_version'))!.user_version;
}

async function countSets(db: SqlExecutor): Promise<number> {
  return (await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM sets'))!.n;
}

export async function exportBackup(db: SqlDriver, scratch: string, now: Date): Promise<Uint8Array> {
  rmSync(scratch, { force: true });
  // One consistent copy, without free pages and out of WAL mode, while the app keeps the file open.
  await db.run('VACUUM INTO ?', [scratch]);
  const data = readFileSync(scratch);
  rmSync(scratch);
  const info: BackupInfo = {
    schema: await schemaVersion(db),
    exported_at: now.toISOString(),
    sets: await countSets(db),
    size: data.length,
  };
  const body = Buffer.concat([Buffer.from(`${JSON.stringify(info)}\n`), data]);
  return Buffer.concat([Buffer.from(`${MAGIC}${CONTAINER} ${sha256(body)}\n`), body]);
}

export function readBackup(file: Uint8Array): { info: BackupInfo; data: Uint8Array } {
  const line = Buffer.from(file.subarray(0, 100)).toString('latin1').split('\n', 1)[0]!;
  const match = /^GYMVOL(\d+) ([0-9a-f]{64})$/.exec(line);
  if (!match) throw new BackupError('not_a_backup', 'unknown header');
  if (Number(match[1]) > CONTAINER) throw new BackupError('newer_version', 'container');
  const body = file.subarray(line.length + 1);
  if (sha256(body) !== match[2]) throw new BackupError('corrupted', 'checksum');
  const end = body.indexOf(NEWLINE);
  return {
    info: JSON.parse(Buffer.from(body.subarray(0, end)).toString('utf8')) as BackupInfo,
    data: body.subarray(end + 1),
  };
}

async function tables(db: SqlExecutor, schema: string): Promise<string[]> {
  const rows = await db.all<{ name: string }>(
    `SELECT name FROM ${schema}.sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
  );
  return rows.map((row) => row.name);
}

/**
 * Replaces everything in `live` with the backup, or changes nothing. The file is checked and
 * brought to the current schema in a separate database; `live` is written in one transaction.
 */
export async function importBackup(
  live: SqlDriver,
  file: Uint8Array,
  scratch: string,
  migrations: Migration[],
): Promise<BackupInfo> {
  const { info, data } = readBackup(file);
  const clean = () => {
    for (const suffix of ['', '-wal', '-shm']) rmSync(scratch + suffix, { force: true });
  };
  clean();
  writeFileSync(scratch, data);
  try {
    const staged = openFile(scratch);
    try {
      const supported = migrations.at(-1)!.version;
      if ((await schemaVersion(staged)) > supported) {
        throw new BackupError('newer_version', `schema ${info.schema}, app ${supported}`);
      }
      const check = await staged.first<{ integrity_check: string }>('PRAGMA integrity_check');
      if (check?.integrity_check !== 'ok') throw new BackupError('corrupted', 'integrity_check');
      if ((await staged.all('PRAGMA foreign_key_check')).length > 0) {
        throw new BackupError('corrupted', 'foreign_key_check');
      }
      if ((await countSets(staged)) !== info.sets) throw new BackupError('corrupted', 'set count');
      await migrate(staged, migrations);
    } finally {
      staged.close();
    }

    await live.run('ATTACH DATABASE ? AS backup', [scratch]);
    try {
      await live.transaction(async (tx) => {
        await tx.exec('PRAGMA defer_foreign_keys = ON');
        const names = await tables(tx, 'main');
        for (const name of names) await tx.exec(`DELETE FROM main.${name}`);
        for (const name of names) {
          const columns = (
            await tx.all<{ name: string }>(`SELECT name FROM pragma_table_info('${name}', 'main')`)
          )
            .map((column) => column.name)
            .join(', ');
          await tx.exec(
            `INSERT INTO main.${name} (${columns}) SELECT ${columns} FROM backup.${name}`,
          );
        }
        if ((await countSets(tx)) !== info.sets) throw new Error('sets lost in the copy');
      });
    } finally {
      await live.exec('DETACH DATABASE backup');
    }
    return info;
  } finally {
    clean();
  }
}

/** Every row of every table, in a stable order: two databases are equal if these are. */
export async function dump(db: SqlExecutor): Promise<Record<string, unknown[]>> {
  const content: Record<string, unknown[]> = {};
  for (const name of (await tables(db, 'main')).sort()) {
    const rows = await db.all(`SELECT * FROM ${name}`);
    content[name] = rows
      .map((row) => JSON.stringify(row))
      .sort()
      .map((row) => JSON.parse(row));
  }
  return content;
}
