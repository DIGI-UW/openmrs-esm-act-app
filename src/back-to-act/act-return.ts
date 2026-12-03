import { getHistory } from '@openmrs/esm-framework';
import { actHomeDashboardMeta } from '../act-home/act-home.meta';
import { communityHomeDashboardMeta } from '../community-home/community-home.meta';
import { dashboardMeta } from '../dashboard/dashboard.meta';
import { dueForProphylaxisDashboardMeta } from '../due-for-prophylaxis/due-for-prophylaxis.meta';
import { patientsOnProphylaxisDashboardMeta } from '../enter-prophylaxis/patients-on-prophylaxis.meta';
import { registryDashboardMeta } from '../registry/registry.meta';
import { screenPositiveDashboardMeta } from '../screen-positive/screen-positive.meta';
import { waitingListDashboardMeta } from '../waiting-list/waiting-list.meta';
import { worklistsDashboardMeta } from '../worklists/worklists.meta';

/** The ACT pages a chart can be opened from, by the name after /home/ in their URL. */
export const actScreens = [
  actHomeDashboardMeta.name,
  registryDashboardMeta.name,
  worklistsDashboardMeta.name,
  waitingListDashboardMeta.name,
  screenPositiveDashboardMeta.name,
  communityHomeDashboardMeta.name,
  dueForProphylaxisDashboardMeta.name,
  patientsOnProphylaxisDashboardMeta.name,
  dashboardMeta.name,
] as const;

export type ActScreenName = (typeof actScreens)[number];

const inChart = (url: URL) => /\/patient\/[^/]+\/chart/.test(url.pathname);

function actScreenOf(url: URL): ActScreenName | null {
  const name = url.pathname.match(/\/home\/([^/]+)/)?.[1];
  return actScreens.find((screen) => screen === name) ?? null;
}

export interface ActReturn {
  screen: ActScreenName;
  /** The page's path and filters when the chart was opened, without the origin. */
  path: string;
}

/** The ACT page the chart was opened from: the latest same-origin, non-chart page in the shell's history, or null when that page is not an ACT screen. */
export function findActReturn(): ActReturn | null {
  const from = getHistory()
    .map((entry) => new URL(entry))
    .reverse()
    .find((url) => url.origin === window.location.origin && !inChart(url));
  const screen = from && actScreenOf(from);
  return screen ? { screen, path: `${from.pathname}${from.search}` } : null;
}
