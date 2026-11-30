import { type APIRequestContext, expect } from '@playwright/test';
import { type Study } from './types';
import { describeResponse } from './rest-error';

export async function getStudyByName(api: APIRequestContext, name: string): Promise<Study | undefined> {
  const res = await api.get('actcore/studies');
  expect(res.ok()).toBeTruthy();
  return (await res.json()).results.find((s: Study) => s.name === name);
}

export async function createStudy(api: APIRequestContext, name: string): Promise<Study> {
  const res = await api.post('actcore/studies', { data: { name } });
  expect(res.ok(), `creating study ${name}: ${await describeResponse(res)}`).toBeTruthy();
  return res.json();
}

/** Studies are programs; retiring one takes it off the Studies page. */
export async function retireStudy(api: APIRequestContext, uuid: string) {
  const res = await api.delete(`program/${uuid}?reason=${encodeURIComponent('E2E test data')}`);
  expect(res.ok(), `retiring study ${uuid}: ${await describeResponse(res)}`).toBeTruthy();
}
