import { createApiClient, type MarkableWeek } from '@gymvol/api-client';

import { rejectNonJsonResponses } from '../../api/errors';
import { changeDeloadWeek, loadDeloadWeeks } from '../deloadWeeks';

const week = (start: string, is_deload = false): MarkableWeek => ({ start, end: start, is_deload });
const WEEKS = [week('2026-12-21'), week('2026-12-14')];
const MARKED = [WEEKS[0], week('2026-12-14', true)];

type Answer = () => Response;
const list =
  (weeks: MarkableWeek[]): Answer =>
  () =>
    Response.json({ timezone: 'UTC', weeks });
const saved: Answer = () => new Response(null, { status: 204 });
const failed: Answer = () => Response.json({}, { status: 500 });
const offline: Answer = () => {
  throw new TypeError('Network request failed');
};

function api(...answers: Answer[]) {
  const requests: string[] = [];
  const client = createApiClient('http://api.test', {
    fetch: async (request) => {
      requests.push(`${request.method} ${new URL(request.url).pathname}`);
      const answer = answers.shift();
      if (!answer) throw new Error('unexpected request');
      return answer();
    },
    middleware: [rejectNonJsonResponses],
  });
  return { client, requests };
}

test('loads the weeks, or tells why not', async () => {
  expect(await loadDeloadWeeks(api(list(WEEKS)).client)).toEqual({ ok: true, weeks: WEEKS });
  expect(await loadDeloadWeeks(api(offline).client)).toEqual({
    ok: false,
    failure: { kind: 'network' },
  });
  expect(await loadDeloadWeeks(api(failed).client)).toMatchObject({
    ok: false,
    failure: { kind: 'status', status: 500 },
  });
});

test('marks and unmarks a week', async () => {
  const { client, requests } = api(saved, saved);

  expect(await changeDeloadWeek(client, WEEKS, '2026-12-14', true)).toEqual({
    weeks: MARKED,
    failure: null,
  });
  expect(await changeDeloadWeek(client, MARKED, '2026-12-14', false)).toEqual({
    weeks: WEEKS,
    failure: null,
  });
  expect(requests).toEqual(['PUT /deload-weeks/2026-12-14', 'DELETE /deload-weeks/2026-12-14']);
});

test('offline: the mark does not change and there is an error', async () => {
  const { client } = api(offline, offline);

  expect(await changeDeloadWeek(client, WEEKS, '2026-12-14', true)).toEqual({
    weeks: WEEKS,
    failure: { kind: 'network' },
  });
});

test('refused by the API: the list as the API has it, and the error', async () => {
  const { client } = api(failed, list(WEEKS));

  expect(await changeDeloadWeek(client, WEEKS, '2026-12-14', true)).toMatchObject({
    weeks: WEEKS,
    failure: { kind: 'status', status: 500 },
  });
});

test('an answer lost after the API saved the mark is not an error', async () => {
  const { client } = api(offline, list(MARKED));

  expect(await changeDeloadWeek(client, WEEKS, '2026-12-14', true)).toEqual({
    weeks: MARKED,
    failure: null,
  });
});
