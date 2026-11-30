import { type APIRequestContext, expect } from '@playwright/test';
import { describeResponse } from './rest-error';

/**
 * Runs ACT Core's flag and adherence refresh if it has never run. Only that refresh creates the patient list each
 * flag's patients join, which the Registry's Flags column reads, and a fresh instance first runs it at night.
 */
export async function ensureFlagsRefreshed(api: APIRequestContext) {
  const status = await api.get('actcore/refresh');
  expect(status.ok(), `reading the flag refresh: ${await describeResponse(status)}`).toBeTruthy();
  if ((await status.json()).lastRefreshed) {
    return;
  }
  const refreshTimeout = 5 * 60 * 1000;
  const res = await api.post('actcore/refresh', { data: {}, timeout: refreshTimeout });
  expect(res.ok(), `refreshing flags and adherence: ${await describeResponse(res)}`).toBeTruthy();
  const result = await res.json();
  if (result.refreshed) {
    expect(result, 'the refresh of flags, lists and adherence').toMatchObject({
      flagsFailed: 0,
      listsFailed: 0,
      adherenceFailed: false,
    });
    return;
  }
  // A refresh already running answers at once, without waiting for it to finish.
  await expect
    .poll(async () => (await (await api.get('actcore/refresh')).json()).lastRefreshed, { timeout: refreshTimeout })
    .toBeTruthy();
}
