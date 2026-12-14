import { useMemo } from 'react';
import useSWR, { type KeyedMutator } from 'swr';
import { openmrsFetch, openmrsFetchAll, restBaseUrl } from '@openmrs/esm-framework';
import { limitRows, useClinicLimit } from '../clinic-limit';
import { isUuid } from '../uuid';

export interface ReportColumn {
  name: string;
  label: string;
  datatype: string;
}

export type ReportRow = Record<string, unknown>;

interface EvaluatedReport {
  dataSets: Array<{ metadata: { columns: Array<ReportColumn> }; rows: Array<ReportRow> }>;
  context?: { contextValues?: { start_of_today?: string } };
}

interface EvaluatedDataset {
  metadata: { columns: Array<ReportColumn> };
  rows: Array<ReportRow>;
  today?: string;
}

export interface ReportDataset {
  columns: Array<ReportColumn>;
  rows: Array<ReportRow>;
  /** The server's date (YYYY-MM-DD) when it evaluated the report, once it has. */
  today?: string;
  isLoading: boolean;
  error: Error | undefined;
  mutate: KeyedMutator<EvaluatedDataset>;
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

async function evaluateReport(reportUuidOrName: string, params: Record<string, string>): Promise<EvaluatedDataset> {
  const uuid = isUuid(reportUuidOrName) ? reportUuidOrName : await findReportUuid(reportUuidOrName);
  const { data } = await openmrsFetch<EvaluatedReport>(
    `${restBaseUrl}/reportingrest/reportdata/${uuid}?${new URLSearchParams(params)}`,
  );
  return { ...data.dataSets[0], today: data.context?.contextValues?.start_of_today?.slice(0, 10) };
}

/**
 * Evaluates a report, given by uuid or by name, and returns its first dataset, and `mutate` to evaluate it again.
 * A failure is not retried. To count as of now, send no endDate; the report defaults it to the server's `today`.
 * The server sends `columns` only with rows, so an empty dataset has none and a screen defines its own headers.
 * For an administrator limited to their clinics (useClinicLimit), only the rows of those clinics are returned, so
 * every list and filter built on a report holds them alone.
 */
export function useReportDataset(reportUuidOrName: string | null, params: Record<string, string> = {}): ReportDataset {
  const { data, error, isLoading, mutate } = useSWR(
    reportUuidOrName ? ['rhd-report-dataset', reportUuidOrName, params] : null,
    () => evaluateReport(reportUuidOrName, params),
    { shouldRetryOnError: false },
  );

  const limit = useClinicLimit();
  const rows = useMemo(() => limitRows(data?.rows ?? [], limit), [data?.rows, limit]);

  return {
    columns: data?.metadata.columns ?? [],
    rows,
    today: data?.today,
    isLoading: isLoading || (Boolean(reportUuidOrName) && limit.status === 'pending'),
    error,
    mutate,
  };
}
