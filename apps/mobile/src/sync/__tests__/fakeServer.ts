import type { SetIn, WorkoutSet } from '@gymvol/api-client';

import { BENCH, PULL_UP } from '../../local/__tests__/fixtures';
import type { SyncApi } from '../api';
import type { PullOutcome, PushOutcome } from '../pushResult';

type Mode =
  | { kind: 'up' }
  | { kind: 'down' }
  /** Applies the push and then loses the answer (the app was killed mid-request). */
  | { kind: 'loseAnswer' }
  | { kind: 'unauthorized' };

/** An in-memory API with the push rules of the backend (LWW, atomic 422, 409, D5 of slice 005). */
export class FakeServer implements SyncApi {
  sets = new Map<string, WorkoutSet>();
  pushes: SetIn[][] = [];
  pulls: (string | null)[] = [];
  mode: Mode = { kind: 'up' };
  /** client_ids that belong to another user (409). */
  foreign = new Set<string>();
  pageSize = 500;
  private stamp = 0;
  private nextId = 1;

  async push(batch: SetIn[]): Promise<PushOutcome> {
    this.pushes.push(batch);
    if (this.mode.kind === 'down') return { kind: 'failed', message: 'network' };
    if (this.mode.kind === 'unauthorized') return { kind: 'unauthorized' };
    // A tombstone skips the load rule, as on the backend (slice 005, D5).
    const detail = batch.flatMap((item, index) =>
      item.deleted_at
        ? []
        : item.exercise_id === BENCH.id && item.weight_kg < 0
          ? [{ type: 'negative_external_load', loc: ['body', 'sets', index, 'weight_kg'] }]
          : item.exercise_id === PULL_UP.id && item.weight_kg <= -80
            ? [
                {
                  type: 'assistance_exceeds_body_weight',
                  loc: ['body', 'sets', index, 'weight_kg'],
                },
              ]
            : [],
    );
    if (detail.length) return { kind: 'invalid', body: { detail } };
    if (batch.some((item) => this.foreign.has(item.client_id))) return { kind: 'conflict' };
    const results = batch.map((item) => {
      const current = this.sets.get(item.client_id);
      if (current && Date.parse(current.updated_at) >= Date.parse(item.updated_at)) {
        return { client_id: item.client_id, status: 'ignored' as const };
      }
      this.sets.set(item.client_id, this.toServer(item, current?.id));
      return { client_id: item.client_id, status: 'applied' as const };
    });
    if (this.mode.kind === 'loseAnswer') {
      this.mode = { kind: 'up' };
      return { kind: 'failed', message: 'timeout' };
    }
    return { kind: 'ok', results };
  }

  async pull(since: string | null): Promise<PullOutcome> {
    this.pulls.push(since);
    if (this.mode.kind === 'down') return { kind: 'failed', message: 'network' };
    if (this.mode.kind === 'unauthorized') return { kind: 'unauthorized' };
    if (since !== null && !/^\d+$/.test(since)) return { kind: 'invalidCursor' };
    const after = since === null ? -1 : Number(since);
    const ordered = [...this.sets.values()]
      .filter((s) => Number(s.server_updated_at) > after)
      .sort((a, b) => Number(a.server_updated_at) - Number(b.server_updated_at));
    const page = ordered.slice(0, this.pageSize);
    const last = page[page.length - 1];
    return {
      kind: 'ok',
      page: {
        sets: page,
        next_cursor: last ? last.server_updated_at : since,
        has_more: ordered.length > page.length,
      },
    };
  }

  /** A change made on another device. */
  write(item: SetIn) {
    this.sets.set(item.client_id, this.toServer(item, this.sets.get(item.client_id)?.id));
  }

  private toServer(item: SetIn, id?: number): WorkoutSet {
    const exercise = item.exercise_id === PULL_UP.id ? PULL_UP : BENCH;
    this.stamp += 1;
    return {
      id: id ?? this.nextId++,
      client_id: item.client_id,
      exercise,
      weight_kg: item.weight_kg,
      effective_load_kg: exercise.load_type === 'external' ? item.weight_kg : 80 + item.weight_kg,
      reps: item.reps,
      is_warmup: item.is_warmup ?? false,
      notes: item.notes ?? null,
      performed_at: item.performed_at,
      updated_at: item.updated_at,
      deleted_at: item.deleted_at ?? null,
      // A counter stands in for the timestamp: the fake cursor is that number.
      server_updated_at: String(this.stamp),
    };
  }
}
