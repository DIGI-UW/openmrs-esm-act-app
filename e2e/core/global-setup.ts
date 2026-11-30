import { randomBytes } from 'node:crypto';
import { request } from '@playwright/test';
import * as dotenv from 'dotenv';
import {
  e2eCardiacClinic,
  e2eOtherClinicUser,
  e2ePrimaryCareClinic,
  e2eUserPassword,
  e2eUsers,
  ensureClinic,
  ensureFlagsRefreshed,
  ensureUser,
} from '../commands';
import { roleStorageState } from './test';

dotenv.config();

async function signIn(username: string, password: string, sessionLocation: string, storageStatePath: string) {
  const requestContext = await request.newContext();
  const token = Buffer.from(`${username}:${password}`).toString('base64');
  const res = await requestContext.post(`${process.env.E2E_BASE_URL}/ws/rest/v1/session`, {
    data: {
      sessionLocation,
      locale: 'en',
    },
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${token}`,
    },
  });
  if (!res.ok() || !(await res.json()).authenticated) {
    throw new Error(`Could not sign in as ${username}: ${res.status()}`);
  }
  await requestContext.storageState({ path: storageStatePath });
  await requestContext.dispose();
}

async function ensureSuiteData() {
  const api = await request.newContext({
    baseURL: `${process.env.E2E_BASE_URL}/ws/rest/v1/`,
    httpCredentials: {
      username: process.env.E2E_USER_ADMIN_USERNAME,
      password: process.env.E2E_USER_ADMIN_PASSWORD,
    },
  });
  await ensureClinic(api, e2eCardiacClinic);
  await ensureClinic(api, e2ePrimaryCareClinic);
  for (const user of [...Object.values(e2eUsers), e2eOtherClinicUser]) {
    await ensureUser(api, user);
  }
  await ensureFlagsRefreshed(api);
  await api.dispose();
}

async function globalSetup() {
  // Playwright hands environment variables set here to the workers.
  process.env.E2E_USER_PASSWORD = `E2e${randomBytes(9).toString('hex')}A1`;
  await signIn(
    process.env.E2E_USER_ADMIN_USERNAME,
    process.env.E2E_USER_ADMIN_PASSWORD,
    process.env.E2E_LOGIN_DEFAULT_LOCATION_UUID,
    'e2e/storageState.json',
  );
  await ensureSuiteData();
  for (const user of Object.values(e2eUsers)) {
    await signIn(user.username, e2eUserPassword(), e2ePrimaryCareClinic.uuid, roleStorageState(user.role));
  }
}

export default globalSetup;
