import createClient, { type Middleware } from 'openapi-fetch';

import type { components, paths } from './schema';

export type { components, paths };
export type { Middleware };

export type HealthResponse = components['schemas']['HealthResponse'];
export type TokenPair = components['schemas']['TokenPair'];
export type Profile = components['schemas']['Profile'];
export type ProfileUpdate = components['schemas']['ProfileUpdate'];
export type ErrorResponse = components['schemas']['ErrorResponse'];
export type ValidationError = components['schemas']['HTTPValidationError'];
export type Exercise = components['schemas']['Exercise'];
export type ExerciseMuscle = components['schemas']['ExerciseMuscle'];
export type LoadType = Exercise['load_type'];
export type MuscleRole = ExerciseMuscle['role'];
export type SetIn = components['schemas']['SetIn'];
export type SetSyncRequest = components['schemas']['SetSyncRequest'];
export type SyncResult = components['schemas']['SyncResult'];
export type SyncItemResult = components['schemas']['SyncItemResult'];
export type SyncStatus = SyncItemResult['status'];
export type WorkoutSet = components['schemas']['WorkoutSet'];
export type SetExercise = components['schemas']['SetExercise'];
export type DaySets = components['schemas']['DaySets'];
export type SetChanges = components['schemas']['SetChanges'];
export type WeekMetrics = components['schemas']['WeekMetrics'];
export type MuscleWeeks = components['schemas']['MuscleWeeks'];
export type ExerciseWeeks = components['schemas']['ExerciseWeeks'];
export type Trend = components['schemas']['Trend'];
export type TrendStatus = Trend['status'];
export type MuscleAlert = components['schemas']['MuscleAlert'];
export type ExerciseAlert = components['schemas']['ExerciseAlert'];
export type DeloadWeeks = components['schemas']['DeloadWeeks'];
export type MarkableWeek = components['schemas']['MarkableWeek'];

export type ApiClient = ReturnType<typeof createApiClient>;

export interface ApiClientOptions {
  /** Custom fetch, e.g. one that adds the access token and renews it on 401. */
  fetch?: (input: Request) => Promise<Response>;
  middleware?: Middleware[];
}

export function createApiClient(baseUrl: string, options: ApiClientOptions = {}) {
  const client = createClient<paths>({ baseUrl, fetch: options.fetch });
  if (options.middleware?.length) {
    client.use(...options.middleware);
  }
  return client;
}
