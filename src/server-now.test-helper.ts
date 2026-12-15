import { vi } from 'vitest';
import { openmrsFetch } from '@openmrs/esm-framework';

/** Whether a request is the read of the server's today, a count of the locations. */
export const readsServerToday = (url: unknown) => String(url).includes('/ws/fhir2/R4/Location?_summary=count');

/** The search bundle the server answers that read with, stamped with its present moment in its own zone. */
export const serverNowBundle = (serverNow: string) => ({
  data: { resourceType: 'Bundle', meta: { lastUpdated: serverNow }, total: 1 },
});

/**
 * Sets the browser's clock to 21:30Z on 13 Dec, its day in a UTC browser, and returns the server's present moment then:
 * 00:30 on 14 Dec in its UTC+3 zone.
 */
export function browserDayBehindServer() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T21:30:00.000Z'));
  return '2026-12-14T00:30:00.000+03:00';
}

/** Answers the read of the server's today with `serverNow`, leaving every other request to the mock as it was. */
export function serveServerNow(serverNow: string) {
  const others = vi.mocked(openmrsFetch).getMockImplementation();
  vi.mocked(openmrsFetch).mockImplementation(((url: string, ...rest: Array<unknown>) =>
    readsServerToday(url) ? Promise.resolve(serverNowBundle(serverNow)) : others?.(url, ...(rest as []))) as never);
}

/** The requests made through the mock, leaving out the read of the server's today. */
export const requestsBesideServerToday = () =>
  vi.mocked(openmrsFetch).mock.calls.filter(([url]) => !readsServerToday(url));
