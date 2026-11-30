import { type APIRequestContext, type PlaywrightWorkerArgs } from '@playwright/test';
import { e2eUserPassword } from './user-operations';

/** A REST client signed in as one of the suite's role accounts, for data a spec needs that user to have made. */
export function apiAs(playwright: PlaywrightWorkerArgs['playwright'], username: string): Promise<APIRequestContext> {
  return playwright.request.newContext({
    baseURL: `${process.env.E2E_BASE_URL}/ws/rest/v1/`,
    storageState: { cookies: [], origins: [] },
    httpCredentials: { username, password: e2eUserPassword() },
  });
}
