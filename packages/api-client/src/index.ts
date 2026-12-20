import createClient from 'openapi-fetch';

import type { components, paths } from './schema';

export type { components, paths };

export type HealthResponse = components['schemas']['HealthResponse'];

export type ApiClient = ReturnType<typeof createApiClient>;

export function createApiClient(baseUrl: string) {
  return createClient<paths>({ baseUrl });
}
