import { getGlobalStore, type Visit } from '@openmrs/esm-framework';

/**
 * The fields ACT reads from the patient chart's store. The chart clears `patientUuid` when it unmounts but keeps
 * `activeVisit`, `workspaceGroupVisitUuid` and `workspaceGroupProps`. It rewrites the last two each time it checks its
 * workspace group; the props object changes only when that check launches the group, or to null when a fresh chart's
 * launch is declined.
 */
export interface PatientChartStore {
  patientUuid?: string | null;
  activeVisit?: Visit | null;
  workspaceGroupVisitUuid?: string | null;
  workspaceGroupProps?: object | null;
}

/** The patient chart's store, created empty when ACT reads it before the chart has loaded. */
export const chartStore = () => getGlobalStore<PatientChartStore>('patient-chart-global-store', {});
