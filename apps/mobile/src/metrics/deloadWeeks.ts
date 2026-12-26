import type { ApiClient, MarkableWeek } from '@gymvol/api-client';

import { classifyError } from '../api/errors';
import { failureFromResponse, type RequestFailure } from '../api/messages';

type DeloadClient = Pick<ApiClient, 'GET' | 'PUT' | 'DELETE'>;

export type DeloadList =
  { ok: true; weeks: MarkableWeek[] } | { ok: false; failure: RequestFailure };

/** The current week and the 12 before it: the server decides which they are (D3). */
export async function loadDeloadWeeks(client: DeloadClient): Promise<DeloadList> {
  try {
    const { data, response } = await client.GET('/deload-weeks');
    return data
      ? { ok: true, weeks: data.weeks }
      : { ok: false, failure: failureFromResponse(response) };
  } catch (err) {
    return { ok: false, failure: { kind: classifyError(err) } };
  }
}

export interface DeloadChange {
  /** What to show from now on. */
  weeks: MarkableWeek[];
  /** Null when the mark is saved. */
  failure: RequestFailure | null;
}

/**
 * Marks or unmarks the week of `start`. Online only (D4): the list changes after the answer. On a
 * failure it reads the list again, because the answer may have been lost after the API saved it.
 */
export async function changeDeloadWeek(
  client: DeloadClient,
  weeks: MarkableWeek[],
  start: string,
  isDeload: boolean,
): Promise<DeloadChange> {
  const options = { params: { path: { week_start: start } } };
  let failure: RequestFailure;
  try {
    const { response } = isDeload
      ? await client.PUT('/deload-weeks/{week_start}', options)
      : await client.DELETE('/deload-weeks/{week_start}', options);
    if (response.ok) {
      return {
        weeks: weeks.map((week) =>
          week.start === start ? { ...week, is_deload: isDeload } : week,
        ),
        failure: null,
      };
    }
    failure = failureFromResponse(response);
  } catch (err) {
    failure = { kind: classifyError(err) };
  }
  const current = await loadDeloadWeeks(client);
  if (!current.ok) return { weeks, failure };
  const saved = current.weeks.some((week) => week.start === start && week.is_deload === isDeload);
  return { weeks: current.weeks, failure: saved ? null : failure };
}
