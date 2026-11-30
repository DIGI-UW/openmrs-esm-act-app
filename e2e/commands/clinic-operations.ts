import { type APIRequestContext, expect } from '@playwright/test';
import { locationTags } from './metadata';
import { type Clinic } from './types';
import { describeResponse } from './rest-error';

// Specs record at these clinics, so a real clinic's figures never change.
export const e2eCardiacClinic: Clinic = {
  uuid: 'e2e0c1b0-0000-4000-8000-00000000000b',
  name: 'E2E Heart Clinic',
  description: 'Public, Tertiary level',
  tags: [locationTags.cardiacClinic, locationTags.login, locationTags.visit],
};

export const e2ePrimaryCareClinic: Clinic = {
  uuid: 'e2e0c1a0-0000-4000-8000-00000000000a',
  name: 'E2E Health Centre',
  description: 'Public, Community level',
  tags: [locationTags.primaryCareClinic, locationTags.login, locationTags.visit],
  parent: e2eCardiacClinic.uuid,
};

async function locationTagUuid(api: APIRequestContext, name: string): Promise<string> {
  const res = await api.get(`locationtag?q=${encodeURIComponent(name)}&v=custom:(uuid,display)`);
  expect(res.ok()).toBeTruthy();
  const tag = (await res.json()).results.find((t: { display: string }) => t.display === name);
  if (!tag) {
    throw new Error(`The server has no location tag named ${name}; is this an ACT distro?`);
  }
  return tag.uuid;
}

export async function ensureClinic(api: APIRequestContext, clinic: Clinic) {
  const tags = await Promise.all(clinic.tags.map((tag) => locationTagUuid(api, tag)));
  const body = {
    name: clinic.name,
    description: clinic.description,
    tags,
    ...(clinic.parent ? { parentLocation: clinic.parent } : {}),
  };
  const existing = await api.get(`location/${clinic.uuid}?v=custom:(uuid,retired)`);
  const res = existing.ok()
    ? await api.post(`location/${clinic.uuid}`, { data: { ...body, retired: false } })
    : await api.post('location', { data: { uuid: clinic.uuid, ...body } });
  expect(res.ok(), `saving clinic ${clinic.name}: ${await describeResponse(res)}`).toBeTruthy();
}
