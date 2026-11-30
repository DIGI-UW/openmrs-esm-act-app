import { type APIRequestContext, expect } from '@playwright/test';
import { describeResponse } from './rest-error';

export type ScreeningCounts = Record<string, number>;

/** One setting's counts that add up: the three age groups make the screened total. */
export function settingCounts(setting: 'school' | 'community' | 'facility', screened: number): ScreeningCounts {
  const children = Math.floor(screened / 2);
  const adolescents = Math.floor(screened / 4);
  return {
    [`${setting}_screened`]: screened,
    [`${setting}_children`]: children,
    [`${setting}_adolescents`]: adolescents,
    [`${setting}_adults`]: screened - children - adolescents,
    [`${setting}_females`]: Math.floor(screened / 3),
    [`${setting}_positive`]: 1,
  };
}

export async function saveScreeningCounts(
  api: APIRequestContext,
  clinic: string,
  month: string,
  counts: ScreeningCounts,
) {
  const current = await api.get(`actcore/screeningcounts?clinic=${clinic}&month=${month}`);
  expect(current.ok(), `reading screening counts: ${await describeResponse(current)}`).toBeTruthy();
  const res = await api.post(`actcore/screeningcounts?clinic=${clinic}&month=${month}`, {
    data: { counts: { ...(await current.json()).counts, ...counts }, notes: 'E2E test data' },
  });
  expect(res.ok(), `saving screening counts: ${await describeResponse(res)}`).toBeTruthy();
}
