import type { ApiClient } from '@gymvol/api-client';

import type { SqlDriver } from '../db/driver';
import { claimDevice, ownedDriver } from '../local/owner';
import { createSyncApi } from './api';
import { createSyncEngine, type Gate, type Schedule, type SyncEngine } from './engine';

/** Whether the user of the session owns the device data (D6 of slice 004). */
export type Owner = 'unknown' | 'owner' | 'foreign';

export interface SessionSync {
  engine: SyncEngine;
  /** The driver for every write of sets in this session: refused if the device is not theirs. */
  userDb: SqlDriver;
  owner(): Owner;
}

/**
 * The sync of one session (ADR-0020): its API client, its user and its engine. Whose the device
 * data are is decided on the device, from the user id of the token, so it also works offline.
 */
export function createSessionSync({
  db,
  userId,
  client,
  onOwner = () => undefined,
  schedule,
}: {
  db: SqlDriver;
  userId: string;
  client: ApiClient;
  /** Called when the owner is known. */
  onOwner?: (owner: Owner) => void;
  schedule?: Schedule;
}): SessionSync {
  const userDb = ownedDriver(db, userId);
  let owner: Owner = 'unknown';

  async function gate(): Promise<Gate> {
    if (owner === 'unknown') {
      try {
        owner = await claimDevice(db, userId);
      } catch {
        return 'unreachable';
      }
      onOwner(owner);
    }
    return owner === 'owner' ? 'open' : 'blocked';
  }

  return {
    engine: createSyncEngine({ db: userDb, api: createSyncApi(client), gate, schedule }),
    userDb,
    owner: () => owner,
  };
}
