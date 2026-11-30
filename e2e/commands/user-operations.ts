import { type APIRequestContext, expect } from '@playwright/test';
import { e2eCardiacClinic, e2ePrimaryCareClinic } from './clinic-operations';
import { type ActRole, actRoles } from './metadata';
import { type ActUser } from './types';
import { describeResponse } from './rest-error';

/** The role accounts' password, which global setup draws afresh for each run so no fixed one reaches an instance. */
export function e2eUserPassword() {
  const password = process.env.E2E_USER_PASSWORD;
  if (!password) {
    throw new Error('E2E_USER_PASSWORD is set by the global setup; run the suite through Playwright');
  }
  return password;
}

// A site administrator with clinics is limited to them, as ACT Core reads actcore.clinics.
export const e2eUsers: Record<ActRole, ActUser> = {
  cc: { username: 'e2e-cc', role: 'cc', familyName: 'Community Clinician', clinics: [e2ePrimaryCareClinic.uuid] },
  dc: { username: 'e2e-dc', role: 'dc', familyName: 'Data Clerk', clinics: [e2ePrimaryCareClinic.uuid] },
  cl: { username: 'e2e-cl', role: 'cl', familyName: 'Clinician', clinics: [e2ePrimaryCareClinic.uuid] },
  sa: { username: 'e2e-sa', role: 'sa', familyName: 'Site Administrator', clinics: [e2ePrimaryCareClinic.uuid] },
  ia: { username: 'e2e-ia', role: 'ia', familyName: 'Instance Administrator', clinics: [] },
  ga: { username: 'e2e-ga', role: 'ga', familyName: 'Global Administrator', clinics: [] },
};

// A clinician at the other clinic, whom the site administrator may not change.
export const e2eOtherClinicUser: ActUser = {
  username: 'e2e-cl-heart',
  role: 'cl',
  familyName: 'Heart Clinician',
  clinics: [e2eCardiacClinic.uuid],
};

export async function getUserByUsername(api: APIRequestContext, username: string) {
  const res = await api.get(
    `user?username=${encodeURIComponent(username)}&includeAll=true&v=custom:(uuid,username,retired,person:(uuid))`,
  );
  expect(res.ok()).toBeTruthy();
  return (await res.json()).results.find((u: { username: string }) => u.username === username) as
    | { uuid: string; username: string; retired: boolean; person: { uuid: string } }
    | undefined;
}

export async function ensureUser(api: APIRequestContext, user: ActUser) {
  const userProperties = { 'actcore.clinics': user.clinics.join(',') };
  const roles = [actRoles[user.role].uuid];
  let existing = await getUserByUsername(api, user.username);
  if (!existing) {
    const res = await api.post('user', {
      data: {
        username: user.username,
        password: e2eUserPassword(),
        roles,
        userProperties,
        person: { names: [{ givenName: 'E2E', familyName: user.familyName }], gender: 'F' },
      },
    });
    expect(res.ok(), `creating user ${user.username}: ${await describeResponse(res)}`).toBeTruthy();
    existing = await getUserByUsername(api, user.username);
  } else {
    if (existing.retired) {
      const unretire = await api.post(`user/${existing.uuid}`, { data: { retired: false } });
      expect(unretire.ok(), `enabling user ${user.username}: ${await describeResponse(unretire)}`).toBeTruthy();
    }
    const res = await api.post(`user/${existing.uuid}`, { data: { roles, userProperties } });
    expect(res.ok(), `updating user ${user.username}: ${await describeResponse(res)}`).toBeTruthy();
    const password = await api.post(`password/${existing.uuid}`, { data: { newPassword: e2eUserPassword() } });
    expect(password.ok(), `resetting ${user.username}'s password: ${await describeResponse(password)}`).toBeTruthy();
  }
  await ensureProvider(api, existing.uuid, existing.person.uuid, user.username);
}

async function ensureProvider(api: APIRequestContext, userUuid: string, personUuid: string, identifier: string) {
  const found = await api.get(`provider?user=${userUuid}&v=custom:(uuid)`);
  expect(found.ok()).toBeTruthy();
  if ((await found.json()).results.length === 0) {
    const res = await api.post('provider', { data: { person: personUuid, identifier } });
    expect(res.ok(), `creating ${identifier}'s provider: ${await describeResponse(res)}`).toBeTruthy();
  }
}

/** Purges a user a spec added, or retires them where the server refuses the purge. */
export async function removeUser(api: APIRequestContext, username: string) {
  const user = await getUserByUsername(api, username);
  if (!user || (await api.delete(`user/${user.uuid}?purge=true`)).ok()) {
    return;
  }
  if (!user.retired) {
    const res = await api.delete(`user/${user.uuid}?reason=${encodeURIComponent('E2E test data')}`);
    expect(res.ok(), `retiring ${username}: ${await describeResponse(res)}`).toBeTruthy();
  }
}
