import type { SqlDriver } from '../db/driver';
import { getMeta, setMeta } from '../local/meta';
import { markRejected, markSynced, nextBatch, recordFailure } from '../local/outbox';
import { mergeServerSets } from '../local/sets';
import type { OutboxEntry } from '../local/types';
import type { SyncApi } from './api';
import { nextDelay } from './backoff';
import { interpretPush, type PushDecision } from './pushResult';

/** Why a cycle was asked for. The last three also reset the wait between attempts. */
export type SyncReason = 'open' | 'saved' | 'retry' | 'foreground' | 'network' | 'manual';

/**
 * done: queue empty and pull finished; retry: no answer, a new cycle is scheduled;
 * stopped: the session ended (401 or dispose), nothing scheduled; blocked: the gate said no.
 */
export type CycleResult = 'done' | 'retry' | 'stopped' | 'blocked';

export type Gate = 'open' | 'blocked' | 'unreachable';

export type Schedule = (task: () => void, ms: number) => () => void;

export interface SyncEngineOptions {
  db: SqlDriver;
  api: SyncApi;
  /**
   * Checked before every cycle. "blocked": the device data belong to another user (D6).
   * "unreachable": the check itself failed (retry later).
   */
  gate?: () => Promise<Gate>;
  schedule?: Schedule;
}

export interface SyncEngine {
  /** Runs a cycle, or joins the running one and asks for another right after it. */
  run(reason: SyncReason): Promise<CycleResult>;
  /** Called whenever the local data may have changed. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Called once at the end of each cycle, with its result. Returns the unsubscribe function. */
  subscribeCycles(listener: (result: CycleResult) => void): () => void;
  /**
   * Cancels the scheduled retry; later runs do nothing. A running cycle stops at its next step:
   * it sends no other batch or page and does not save an answer that arrives late (ADR-0020).
   */
  dispose(): void;
}

const RESETS: ReadonlySet<SyncReason> = new Set(['foreground', 'network', 'manual']);

const defaultSchedule: Schedule = (task, ms) => {
  const timer = setTimeout(task, ms);
  return () => clearTimeout(timer);
};

type Step = 'continue' | Exclude<CycleResult, 'done' | 'blocked'>;

export function createSyncEngine({
  db,
  api,
  gate = async () => 'open',
  schedule = defaultSchedule,
}: SyncEngineOptions): SyncEngine {
  const listeners = new Set<() => void>();
  const cycleListeners = new Set<(result: CycleResult) => void>();
  let running: Promise<CycleResult> | null = null;
  let again = false;
  let failures = 0;
  let cancelRetry: (() => void) | null = null;
  let disposed = false;

  function notify() {
    for (const listener of listeners) listener();
  }

  async function apply(batch: OutboxEntry[], decision: PushDecision): Promise<Step> {
    switch (decision.kind) {
      case 'synced':
        await db.transaction((tx) => markSynced(tx, decision.entries));
        notify();
        return 'continue';
      case 'rejected':
        await db.transaction(async (tx) => {
          for (const { entry, code } of decision.rejected) await markRejected(tx, entry, code);
        });
        notify();
        // The other items of the batch are still queued: the next loop sends them at once.
        return 'continue';
      case 'bisect':
        for (const entry of batch) {
          const step = await send([entry]);
          if (step !== 'continue') return step;
        }
        return 'continue';
      case 'stop':
        return 'stopped';
      case 'retry':
        await recordFailure(
          db,
          batch.map((e) => e.seq),
          decision.message,
        );
        return 'retry';
    }
  }

  async function send(batch: OutboxEntry[]): Promise<Step> {
    if (disposed) return 'stopped';
    const outcome = await api.push(batch.map((e) => e.payload));
    // If the server did apply it, the next session sends it again and gets "ignored" (LWW).
    if (disposed) return 'stopped';
    return apply(batch, interpretPush(batch, outcome));
  }

  async function push(): Promise<Step> {
    for (;;) {
      const batch = await nextBatch(db);
      if (batch.length === 0) return 'continue';
      const step = await send(batch);
      if (step !== 'continue') return step;
    }
  }

  async function pull(): Promise<CycleResult> {
    let restarted = false;
    for (;;) {
      const cursor = await getMeta(db, 'pull_cursor');
      if (disposed) return 'stopped';
      const outcome = await api.pull(cursor);
      if (disposed) return 'stopped';
      switch (outcome.kind) {
        case 'ok':
          await mergeServerSets(db, outcome.page.sets, outcome.page.next_cursor);
          notify();
          if (!outcome.page.has_more) return 'done';
          break;
        case 'invalidCursor':
          // A cursor the server no longer reads: pulling from the start is safe (merge is LWW).
          if (cursor === null || restarted) return 'retry';
          restarted = true;
          await setMeta(db, 'pull_cursor', null);
          break;
        case 'unauthorized':
          return 'stopped';
        case 'failed':
          return 'retry';
      }
    }
  }

  async function cycle(): Promise<CycleResult> {
    try {
      if (disposed) return 'stopped';
      const access = await gate();
      if (access === 'blocked') return 'blocked';
      if (access === 'unreachable') return 'retry';
      const step = await push();
      return step === 'continue' ? await pull() : step;
    } catch {
      // A local storage error: keep everything queued and try again later.
      return disposed ? 'stopped' : 'retry';
    }
  }

  function afterCycle(result: CycleResult) {
    running = null;
    if (disposed) return;
    if (result === 'retry') {
      failures += 1;
      cancelRetry = schedule(() => {
        cancelRetry = null;
        void run('retry');
      }, nextDelay(failures));
    } else if (result === 'done') {
      failures = 0;
    }
    notify();
    for (const listener of cycleListeners) listener(result);
  }

  function run(reason: SyncReason): Promise<CycleResult> {
    if (disposed) return Promise.resolve('blocked');
    if (RESETS.has(reason)) failures = 0;
    if (running) {
      again = true;
      return running;
    }
    cancelRetry?.();
    cancelRetry = null;
    const current = (async () => {
      let result: CycleResult;
      do {
        again = false;
        result = await cycle();
      } while (again && result === 'done');
      return result;
    })();
    running = current;
    void current.then(afterCycle);
    return current;
  }

  return {
    run,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeCycles(listener) {
      cycleListeners.add(listener);
      return () => cycleListeners.delete(listener);
    },
    dispose() {
      disposed = true;
      cancelRetry?.();
      cancelRetry = null;
      listeners.clear();
      cycleListeners.clear();
    },
  };
}
