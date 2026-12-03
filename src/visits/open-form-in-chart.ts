import { type TFunction } from 'i18next';
import { launchWorkspace2, navigate, showSnackbar } from '@openmrs/esm-framework';
import { fetchForm } from '../flag-gaps/flag-gaps.resource';
import { patientChartUrl } from '../patient-chart-url';
import { findActiveVisit, startVisit } from './start-visit';
import { visitWaitMs } from './open-form-in-visit';
import { chartStore, type PatientChartStore } from './patient-chart-store';

// A group launched before `before` was read left its visit uuid behind, so only a new launch counts.
const chartHas = (state: PatientChartStore, before: PatientChartStore, patientUuid: string, visitUuid: string) =>
  state.patientUuid === patientUuid &&
  state.workspaceGroupVisitUuid === visitUuid &&
  state.workspaceGroupProps !== before.workspaceGroupProps;

/** Resolves opened when the chart launches its group for this patient and visit, left if the user navigates away, late after visitWaitMs. */
function chartOpens(patientUuid: string, visitUuid: string, before: PatientChartStore) {
  return new Promise<'opened' | 'left' | 'late'>((resolve) => {
    const done = (outcome: 'opened' | 'left' | 'late') => {
      unsubscribe();
      window.removeEventListener('single-spa:routing-event', onRoute);
      clearTimeout(timer);
      resolve(outcome);
    };
    const onRoute = () => !window.location.pathname.includes(`/patient/${patientUuid}/chart`) && done('left');
    const unsubscribe = chartStore().subscribe(
      (state) => chartHas(state, before, patientUuid, visitUuid) && done('opened'),
    );
    window.addEventListener('single-spa:routing-event', onRoute);
    const timer = setTimeout(() => done('late'), visitWaitMs);
    if (chartHas(chartStore().getState(), before, patientUuid, visitUuid)) {
      done('opened');
    }
  });
}

/**
 * Opens a form in the patient's chart from outside it: finds or starts their visit, opens the chart's summary,
 * and opens the form there once the chart has taken the visit.
 */
export async function openFormInChart(
  t: TFunction,
  {
    patientUuid,
    formUuid,
    visitType,
    location,
  }: { patientUuid: string; formUuid: string; visitType: string; location: string },
) {
  try {
    const form = await fetchForm(formUuid);
    const active = await findActiveVisit(patientUuid);
    const visit = active ?? (await startVisit(t, patientUuid, visitType, location));
    const before = chartStore().getState();
    navigate({ to: `${patientChartUrl(patientUuid)}/Patient Summary` });
    const outcome = await chartOpens(patientUuid, visit.uuid, before);
    if (outcome === 'left') {
      return;
    }
    if (outcome === 'late') {
      showSnackbar({
        kind: 'error',
        title: t('couldNotOpenForm', 'Could not open the form'),
        subtitle: active
          ? t('openFormFromClinicalForms', 'Open the form from Clinical forms.')
          : t('openFromClinicalForms', 'The visit has started. Open the form from Clinical forms.'),
      });
      return;
    }
    await launchWorkspace2('patient-form-entry-workspace', {
      workspaceTitle: form.display,
      form,
      encounterUuid: '',
      additionalProps: { mode: 'enter', openClinicalFormsWorkspaceOnFormClose: false },
    });
  } catch (e) {
    showSnackbar({ kind: 'error', title: t('couldNotOpenForm', 'Could not open the form'), subtitle: e?.message });
  }
}
