import { readFileSync } from 'node:fs';

import type { Migration } from '../../../../apps/mobile/src/db/migrations.ts';

export const LOCAL_MIGRATIONS: Migration[] = [
  { version: 1, sql: readFileSync(new URL('./schema.sql', import.meta.url), 'utf8') },
];
