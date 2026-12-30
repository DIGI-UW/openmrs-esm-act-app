import useSWR from 'swr';
import { openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';
import { followServerToday } from '../reports/follow-server-today';
import { type RunChartPeriod } from './run-chart-metrics';
import { type RunChartPoint } from './run-chart-stats';

export interface RunChartParams {
  metric: string;
  /** A clinic's location uuid, or null for every clinic. */
  clinic: string | null;
  /** YYYY-MM-DD, or empty for the year before the end. */
  startDate: string;
  /** YYYY-MM-DD, or empty for the server's today. */
  endDate: string;
  points: RunChartPeriod;
}

export interface RunChartSeries {
  points: Array<RunChartPoint>;
  /** Of the points' values, none counted for a point with no value; null with no value at all. */
  median: number | null;
}

/** ACT Core's answer: every metric's points over the range, calculated when asked. */
export interface RunChart {
  startDate: string;
  endDate: string;
  period: RunChartPeriod;
  metrics: Record<string, RunChartSeries>;
}

/** The request for a range: the metric is left out, as ACT Core answers every metric at once. */
function urlOf(params: RunChartParams) {
  const query = new URLSearchParams({ points: params.points });
  if (params.startDate) {
    query.set('startDate', params.startDate);
  }
  if (params.endDate) {
    query.set('endDate', params.endDate);
  }
  if (params.clinic) {
    query.set('clinic', params.clinic);
  }
  return `${restBaseUrl}/actcore/runchart?${query}`;
}

/**
 * A metric over a range in points of the period, for the clinic; null params ask for nothing. ACT Core calculates every
 * metric in one pass, so one request serves every metric asked for over the same range, and the metric is read from it.
 * The range ACT Core charted is given as `startDate` and `endDate`.
 */
export function useRunChart(params: RunChartParams | null) {
  const { data, error, isLoading, mutate } = useSWR(
    params ? urlOf(params) : null,
    async (url: string) => {
      const { data } = await openmrsFetch<RunChart>(url);
      return data;
    },
    { shouldRetryOnError: false, ...(params && !params.endDate && followServerToday) },
  );
  const series = params ? data?.metrics?.[params.metric] : undefined;
  return {
    points: series?.points ?? [],
    median: series?.median ?? null,
    startDate: data?.startDate ?? null,
    endDate: data?.endDate ?? null,
    isLoading: Boolean(params) && isLoading,
    error: error as Error | undefined,
    mutate,
  };
}
