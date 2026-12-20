import type { SqlExecutor } from '../db/driver';

export type MetaKey = 'owner_user_id' | 'pull_cursor';

export async function getMeta(db: SqlExecutor, key: MetaKey): Promise<string | null> {
  const row = await db.first<{ value: string | null }>('SELECT value FROM meta WHERE key = ?', [
    key,
  ]);
  return row?.value ?? null;
}

export async function setMeta(db: SqlExecutor, key: MetaKey, value: string | null): Promise<void> {
  await db.run(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}
