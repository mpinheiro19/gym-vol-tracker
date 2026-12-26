/** Imports a backup in its own process, to be killed by backup.test.ts. */
import { readFileSync } from 'node:fs';

import { importBackup } from '../src/backup.ts';
import { openFile } from '../src/nodeDriver.ts';
import { LOCAL_MIGRATIONS } from '../src/schema.ts';

const [, , path, backup] = process.argv as [string, string, string, string];
const db = openFile(path);
const { transaction } = db;
db.transaction = (task) => {
  process.stdout.write('copying\n');
  return transaction(task);
};
await importBackup(db, readFileSync(backup), `${path}.staged`, LOCAL_MIGRATIONS);
// Stay alive: the parent always kills this process.
setInterval(() => undefined, 1000);
