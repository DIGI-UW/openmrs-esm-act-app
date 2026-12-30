import { useMemo } from 'react';
import useSWR from 'swr';
import { openmrsFetch, openmrsFetchAll, restBaseUrl } from '@openmrs/esm-framework';
import { limitRows, useClinicLimit } from '../clinic-limit';
import { isUuid } from '../uuid';
import { followServerToday } from './follow-server-today';

export interface ReportColumn {
  name: string;
  label: string;
  datatype: string;
}

export type ReportRow = Record<string, unknown>;

interface EvaluatedReport {
  dataSets: Array<{ metadata: { columns: Array<ReportColumn> }; rows: Array<ReportRow> }>;
  context?: { parameterValues?: Record<string, unknown>; contextValues?: Record<string, unknown> };
}

/**
 * The day of a date the server wrote in its own time zone, such as 2026-12-17 for 2026-12-17T00:00:00.000+1400,
 * read from the text so the browser's time zone cannot move it.
 */
export function serverDay(value: unknown): string | null {
  const match = typeof value === 'string' ? value.match(/^\d{4}-\d{2}-\d{2}/) : null;
  return match ? match[0] : null;
}

/** reportDefinition?q matches names containing the text, so the exact name is picked from its hits. */
async function findReportUuid(name: string) {
  const { data } = await openmrsFetchAll<{ uuid: string; name: string }>(
    `${restBaseUrl}/reportingrest/reportDefinition?q=${encodeURIComponent(name)}&v=custom:(uuid,name)`,
  );
  const report = data.results.find((definition) => definition.name === name);
  if (!report) {
    throw new Error(`No report is named "${name}"`);
  }
  return report.uuid;
}

async function evaluateReport(reportUuidOrName: string, params: Record<string, string>) {
  const uuid = isUuid(reportUuidOrName) ? reportUuidOrName : await findReportUuid(reportUuidOrName);
  const { data } = await openmrsFetch<EvaluatedReport>(
    `${restBaseUrl}/reportingrest/reportdata/${uuid}?${new URLSearchParams(params)}`,
  );
  const { parameterValues = {}, contextValues = {} } = data.context ?? {};
  return {
    ...data.dataSets[0],
    today: serverDay(contextValues.start_of_today),
    startDate: serverDay(parameterValues.startDate),
    endDate: serverDay(parameterValues.endDate),
  };
}

/**
 * Evaluates a report, given by uuid or by name, and returns its first dataset, and `mutate` to evaluate it again.
 * A failure is not retried, and while other params load the last answer is kept, with isLoading true.
 * The server sends `columns` only with rows, so an empty dataset has none and a screen defines its own headers.
 * For an administrator limited to their clinics (useClinicLimit), only the rows of those clinics are returned, so
 * every list and filter built on a report holds them alone.
 * A date parameter left out takes the report's default on the server, such as the server's today for `endDate`; the
 * result gives the server's `today` and the `startDate` and `endDate` the report was evaluated for, each as YYYY-MM-DD,
 * so a screen labels the figures with the days they count rather than the browser's.
 */
export function useReportDataset(
  reportUuidOrName: string | null,
  params: Record<string, string> = {},
): {
  columns: Array<ReportColumn>;
  rows: Array<ReportRow>;
  /** The server's today, and the days the report was evaluated for, as YYYY-MM-DD; absent until it answers. */
  today?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  isLoading: boolean;
  error: any;
  mutate: () => Promise<unknown>;
} {
  const { data, error, isLoading, mutate } = useSWR(
    reportUuidOrName ? ['rhd-report-dataset', reportUuidOrName, params] : null,
    () => evaluateReport(reportUuidOrName, params),
    // The last answer's days and rows stay while the next loads, so a label never goes blank or falls back to the browser.
    { shouldRetryOnError: false, keepPreviousData: true, ...(!params.endDate && followServerToday) },
  );

  const limit = useClinicLimit();
  const rows = useMemo(() => limitRows(data?.rows ?? [], limit), [data?.rows, limit]);

  return {
    columns: data?.metadata.columns ?? [],
    rows,
    today: data?.today,
    startDate: data?.startDate,
    endDate: data?.endDate,
    isLoading: isLoading || (Boolean(reportUuidOrName) && limit.status === 'pending'),
    error,
    mutate,
  };
}
