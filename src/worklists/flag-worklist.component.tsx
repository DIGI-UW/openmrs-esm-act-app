import React, { useMemo } from 'react';
import dayjs from 'dayjs';
import { type TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { formatDate, useConfig } from '@openmrs/esm-framework';
import { rowFlags } from '../registry/registry-filters';
import { bothClinics, useRegistryReport, useSessionClinicReport } from '../registry/registry.resource';
import { type ReportRow } from '../reports/report-dataset.resource';
import { parseReportDate } from '../reports/report-date';
import { useRhdFlagList } from '../rhd-flags/rhd-flag-lists.resource';
import { useServerToday } from '../server-now';
import { type FlagWorklistConfig } from './flag-worklists';
import { Worklist, type WorklistState, WorklistTable, whyKey } from './worklist.component';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How long the patient has been on the flag's list to the server's today, from the registry report's name=YYYY-MM-DD
 * pairs.
 */
function onListSince(t: TFunction, row: ReportRow, flag: string, today: Date) {
  const pair = String(row.rhd_flag_dates ?? '')
    .split('|')
    .find((p) => p.slice(0, p.lastIndexOf('=')) === flag);
  const since = pair && parseReportDate(pair.slice(pair.lastIndexOf('=') + 1));
  if (!since) {
    return '';
  }
  return t('onListForDays', 'On the list for {{count}} days', {
    count: Math.round((today.getTime() - since.getTime()) / DAY_MS),
  });
}

/** The date the patient is due by: "Overdue · was due …" once the server's today has passed it, else "Due …". */
function dueBy(t: TFunction, value: unknown, today: Date) {
  const due = parseReportDate(value);
  if (!due) {
    return '';
  }
  const date = formatDate(due, { time: false, noToday: true });
  return due < today
    ? t('overdueWasDue', 'Overdue · was due {{date}}', { date })
    : t('dueOn', 'Due {{date}}', { date });
}

/**
 * A worklist of the registry patients on one flag's list, as its extension's config names the flag, its tile counting
 * the patients it lists; nothing where the flag has no list.
 */
export default function FlagWorklist(state: WorklistState) {
  const { t } = useTranslation();
  const config = useConfig<FlagWorklistConfig>();
  const { flag, tone, dueDateColumn } = config;
  const title = t(config.title);
  const { list, isLoading, error } = useRhdFlagList(flag);
  const registry = useSessionClinicReport(useRegistryReport(), bothClinics);
  const { today } = useServerToday();
  const entries = useMemo(() => {
    const day = dayjs(today).toDate();
    return registry.rows
      .filter((row) => rowFlags(row).includes(flag))
      .map((row) => ({
        row,
        why: dueDateColumn ? dueBy(t, row[dueDateColumn], day) : onListSince(t, row, flag, day),
        whyKey: dueDateColumn ? whyKey('', parseReportDate(row[dueDateColumn])) : undefined,
      }));
  }, [registry.rows, flag, dueDateColumn, t, today]);
  if (!isLoading && !error && !list) {
    return null;
  }
  return (
    <Worklist
      state={state}
      title={title}
      tone={tone}
      count={isLoading || registry.isLoading ? undefined : entries.length}
      error={error ?? registry.error}
      list={
        <WorklistTable
          title={title}
          csvName={flag.toLowerCase().replace(/\W+/g, '-')}
          entries={entries}
          isLoading={registry.isLoading}
          error={registry.error}
        />
      }
    />
  );
}
