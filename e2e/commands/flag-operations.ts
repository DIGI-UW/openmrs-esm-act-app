import { type APIRequestContext, expect } from '@playwright/test';
import { describeResponse } from './rest-error';

/**
 * Runs ACT Core's flag and adherence refresh if it has never run, and waits for one that is running to finish. Only
 * that refresh creates the patient list each flag's patients join, which the Registry's Flags column reads, and a
 * fresh instance first runs it at night. A patient saved while it runs joins those lists only when it ends.
 */
export async function ensureFlagsRefreshed(api: APIRequestContext) {
  const status = await api.get('actcore/refresh');
  expect(status.ok(), `reading the flag refresh: ${await describeResponse(status)}`).toBeTruthy();
  const { lastRefreshed, running } = await status.json();
  if (lastRefreshed && !running) {
    return;
  }
  const refreshTimeout = 5 * 60 * 1000;
  if (!running) {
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
  }
  // A refresh already running answers at once, without waiting for it to finish.
  await expect
    .poll(
      async () => {
        const now = await (await api.get('actcore/refresh')).json();
        return Boolean(now.lastRefreshed) && !now.running;
      },
      { message: 'the flag refresh running to finish', timeout: refreshTimeout },
    )
    .toBe(true);
}

/**
 * Waits until ACT Core records since when the named flag is raised for the patient, which it does after the save
 * commits, or once a full refresh running then ends.
 */
export async function waitForFlagRaised(api: APIRequestContext, patientUuid: string, flagName: string) {
  await expect
    .poll(
      async () => {
        const res = await api.get(`actcore/raisedflags?patient=${patientUuid}`);
        expect(res.ok(), `reading the raised flags: ${await describeResponse(res)}`).toBeTruthy();
        const raised: Array<{ display: string; raisedSince: string | null }> = (await res.json()).results;
        return raised.find((flag) => flag.display === flagName)?.raisedSince;
      },
      { message: `the flag ${flagName} raised`, timeout: 60 * 1000 },
    )
    .toBeTruthy();
}
