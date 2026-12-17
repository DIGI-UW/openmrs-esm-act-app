import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import useSWR, { type ScopedMutator } from 'swr';
import { formatDate, getCoreTranslation, openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';
import { followServerToday } from '../reports/follow-server-today';

export const settings = ['school', 'community', 'facility'] as const;
export const metrics = ['screened', 'children', 'adolescents', 'adults', 'females', 'positive'] as const;

export type Setting = (typeof settings)[number];
export type Metric = (typeof metrics)[number];
/** By ACT Core's column, `<setting>_<metric>`. */
export type Counts = Record<string, number>;

export interface ScreeningMonth {
  clinic: string;
  /** YYYY-MM. */
  month: string;
  /** False for a month nobody has entered, whose counts are zeros. */
  saved: boolean;
  counts: Counts;
  notes: string | null;
  /** The server's month, YYYY-MM. */
  currentMonth: string;
}

export interface ScreeningSummary {
  startMonth: string;
  endMonth: string;
  /** How many clinic months were entered in the range. */
  months: number;
  screened: number;
  females: number;
  positive: number;
  negative: number;
  children: number;
  adolescents: number;
  adults: number;
  settings: Record<Setting, number>;
  /** The server's month, YYYY-MM. */
  currentMonth: string;
}

const screeningCountsUrl = `${restBaseUrl}/actcore/screeningcounts`;

export const column = (setting: Setting, metric: Metric) => `${setting}_${metric}`;

/** How many months back the Screening counts page and the Dashboard's Screening counts tab go. */
export const screeningMonthsOffered = 36;

/** The server's month, as ACT Core gives it, and the ones before it, newest first, as YYYY-MM. */
export const recentMonths = (currentMonth: string, count: number) =>
  Array.from({ length: count }, (_, back) => dayjs(`${currentMonth}-01`).subtract(back, 'month').format('YYYY-MM'));

/** A `YYYY-MM` month as the framework names it, with its year unless `year` is false. */
export const monthName = (month: string, { year = true } = {}) =>
  formatDate(dayjs(`${month}-01`).toDate(), { day: false, year, time: false, noToday: true });

/** What the Screening counts page and the Dashboard call each setting and count. */
export function useScreeningLabels() {
  const { t } = useTranslation();
  const settingLabel: Record<Setting, string> = {
    school: t('school', 'School'),
    community: t('community', 'Community'),
    facility: t('healthFacility', 'Health facility'),
  };
  const metricLabel: Record<Metric, string> = {
    screened: t('screened', 'Screened'),
    children: t('children0to9', 'Children 0-9'),
    adolescents: t('adolescents10to19', 'Adolescents 10-19'),
    adults: t('adults20plus', 'Adults 20+'),
    females: getCoreTranslation('female'),
    positive: t('positive', 'Positive'),
  };
  return { settingLabel, metricLabel };
}

const monthUrl = (clinic: string, month?: string) =>
  `${screeningCountsUrl}?clinic=${encodeURIComponent(clinic)}${month ? `&month=${encodeURIComponent(month)}` : ''}`;

/** The clinic's counts for the month, or with no month for the last one ended on the server's calendar. */
export function useScreeningMonth(clinic: string | null, month?: string) {
  const url = clinic ? monthUrl(clinic, month) : null;
  const { data, error, isLoading, mutate } = useSWR<ScreeningMonth, Error>(
    url,
    async (key: string) => (await openmrsFetch<ScreeningMonth>(key)).data,
    // A refetch while counts are being typed would put the saved ones back over them.
    { revalidateOnFocus: false, revalidateOnReconnect: false },
  );
  return { month: data, error, isLoading, mutate };
}

/**
 * Replaces the clinic's month and caches ACT Core's answer as that month, and as the clinic's month asked for with no
 * month when that is the one, or throws its 400 saying what does not add up. `mutate` is the caller's
 * `useSWRConfig().mutate`, as `useSWR`'s is bound to whichever month is on screen.
 */
export async function saveScreeningMonth(
  clinic: string,
  month: string,
  counts: Counts,
  notes: string,
  mutate: ScopedMutator,
) {
  const url = monthUrl(clinic, month);
  const { data } = await openmrsFetch<ScreeningMonth>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { counts, notes },
  });
  await mutate(url, data, { revalidate: false });
  await mutate<ScreeningMonth>(monthUrl(clinic), (shown) => (shown?.month === month ? data : shown), {
    revalidate: false,
  });
}

/**
 * The sums of the clinics' months, or of every clinic with none given; nothing is fetched while params is null. Without
 * months, ACT Core sums the twelve to the last one ended on its calendar.
 */
export function useScreeningSummary(params: { clinics: Array<string>; startMonth?: string; endMonth?: string } | null) {
  const url = params
    ? `${screeningCountsUrl}/summary?${[
        ...params.clinics.map((clinic) => `clinic=${encodeURIComponent(clinic)}`),
        ...(params.startMonth ? [`startMonth=${params.startMonth}`] : []),
        ...(params.endMonth ? [`endMonth=${params.endMonth}`] : []),
      ].join('&')}`
    : null;
  const { data, error, isLoading, mutate } = useSWR<ScreeningSummary, Error>(
    url,
    async (key: string) => (await openmrsFetch<ScreeningSummary>(key)).data,
    { shouldRetryOnError: false, ...(params && !params.endMonth && followServerToday) },
  );
  return { summary: data, error, isLoading, mutate };
}
