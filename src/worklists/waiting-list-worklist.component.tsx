import React from 'react';
import { useTranslation } from 'react-i18next';
import { useConfig, Worklist, type WorklistState, WorklistSection } from '@openmrs/esm-framework';
import { type Config } from '../config-schema';
import { bothClinics, useSessionClinicReport } from '../registry/registry.resource';
import { useReportDataset } from '../reports/report-dataset.resource';
import { WaitingListTable } from '../waiting-list/waiting-list.component';

/** The patients waiting for a procedure, shown as the Procedural waiting list shows them, with its filters and ranking. */
export default function WaitingListWorklist(state: WorklistState) {
  const { t } = useTranslation();
  const { waitingList } = useConfig<Config>();
  const { rows, isLoading, error } = useSessionClinicReport(useReportDataset(waitingList.report), bothClinics);
  const title = t('proceduralWaitingList', 'Procedural waiting list');
  return (
    <Worklist
      state={state}
      title={title}
      status="critical"
      count={isLoading ? undefined : rows.length}
      error={error}
      list={
        <WorklistSection title={title}>
          <WaitingListTable />
        </WorklistSection>
      }
    />
  );
}
