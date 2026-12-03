import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  launchWorkspace2,
  openmrsFetch,
  restBaseUrl,
  showSnackbar,
  useConfig,
  useSession,
  useVisit,
} from '@openmrs/esm-framework';
import { type Config } from '../config-schema';
import { fetchForm } from '../flag-gaps/flag-gaps.resource';
import { focusFormQuestion } from '../flag-gaps/focus-question';
import { startVisit } from './start-visit';
import { chartStore } from './patient-chart-store';

/** How long to wait for the patient chart to take a visit just started, before giving up on the form. */
export const visitWaitMs = 10000;

// Shared by every launch, as new props for an open form make the workspace ask to close it.
const editProps = { mode: 'edit', openClinicalFormsWorkspaceOnFormClose: false };
const enterProps = { mode: 'enter', openClinicalFormsWorkspaceOnFormClose: false };
// Shared by every card for the same reason, as a remounted or another card would pass a new form.
const forms = new Map<string, ReturnType<typeof fetchForm>>();

/** Forgets the forms fetched so far, for tests that serve a form afresh. */
export function forgetOpenedForms() {
  forms.clear();
}

/** Resolves true once the chart has relaunched its workspace group with the visit, or false after visitWaitMs. */
function chartTakes(visitUuid: string) {
  return new Promise<boolean>((resolve) => {
    const done = (taken: boolean) => {
      unsubscribe();
      clearTimeout(timer);
      resolve(taken);
    };
    const unsubscribe = chartStore().subscribe((state) => state.workspaceGroupVisitUuid === visitUuid && done(true));
    const timer = setTimeout(() => done(false), visitWaitMs);
    // A revalidation already in flight can relaunch the chart with the visit before this subscribes.
    if (chartStore().getState().workspaceGroupVisitUuid === visitUuid) {
      done(true);
    }
  });
}

/**
 * The patient's latest saved encounter of the form's encounter type, for a form that holds one current record per
 * patient; null when they have none.
 */
export async function latestEncounterOf(patientUuid: string, encounterTypeUuid: string) {
  const { data } = await openmrsFetch<{ results?: Array<{ uuid: string; encounterDatetime: string }> }>(
    `${restBaseUrl}/encounter?patient=${patientUuid}&encounterType=${encounterTypeUuid}&v=custom:(uuid,encounterDatetime)`,
  );
  const encounters = data?.results ?? [];
  return encounters.reduce<{ uuid: string; encounterDatetime: string } | null>(
    (latest, encounter) =>
      !latest || new Date(encounter.encounterDatetime) > new Date(latest.encounterDatetime) ? encounter : latest,
    null,
  );
}

/** Launches the form entry workspace; a workspace that is already open in that window passes its launchChildWorkspace. */
export type FormLauncher = (workspaceName: string, workspaceProps: object) => unknown;

/**
 * Opens a form in the patient chart's form entry workspace, first starting a visit when the patient has none, and
 * when a concept is given, at the question that records it.
 * Inside the patient chart only, as it waits for the chart's workspace group to take the new visit.
 * From a workspace that shares the form entry window, pass its launchChildWorkspace: launching the form as a new
 * root workspace there replaces that workspace, so closing the form does not return to it. It is not used after
 * starting a visit, as the chart has closed that workspace by then.
 * A form in `singleRecordForms`, such as Patient Information, holds one current record per patient: for a patient who
 * has one, it opens their latest for editing, without starting a visit, rather than adding a second.
 * Given an `encounterUuid`, it opens that saved record for editing in the same way.
 */
export function useOpenFormInVisit(patientUuid: string, launch: FormLauncher = launchWorkspace2) {
  const { t } = useTranslation();
  const { visitType, singleRecordForms } = useConfig<Config>();
  const { sessionLocation } = useSession();
  const { activeVisit, isLoading, mutate } = useVisit(patientUuid);
  const [isOpening, setIsOpening] = useState(false);
  const opening = useRef(false);

  const open = useCallback(
    async (formUuid: string, focusConcept?: string, encounterUuid?: string) => {
      // A second click while a visit is starting would start a second visit.
      if (opening.current) {
        return;
      }
      opening.current = true;
      setIsOpening(true);
      // The chart's active visit can be newer than useVisit's, when the visit was just started in the chart.
      const hasVisit = chartStore().getState().activeVisit?.patient?.uuid === patientUuid || Boolean(activeVisit);
      try {
        if (!forms.has(formUuid)) {
          forms.set(formUuid, fetchForm(formUuid));
        }
        const form = await forms.get(formUuid).catch((e) => {
          forms.delete(formUuid);
          throw e;
        });
        const latest = encounterUuid
          ? { uuid: encounterUuid }
          : singleRecordForms.includes(formUuid) && form.encounterType?.uuid
            ? await latestEncounterOf(patientUuid, form.encounterType.uuid)
            : null;
        if (latest) {
          const launched = await launch('patient-form-entry-workspace', {
            workspaceTitle: form.display,
            form,
            encounterUuid: latest.uuid,
            additionalProps: editProps,
          });
          if (focusConcept && launched !== false) {
            focusFormQuestion(form, focusConcept).catch(() => undefined);
          }
          return;
        }
        if (!hasVisit) {
          const visit = await startVisit(t, patientUuid, visitType, sessionLocation?.uuid);
          mutate();
          if (!(await chartTakes(visit.uuid))) {
            showSnackbar({
              kind: 'error',
              title: t('couldNotOpenForm', 'Could not open the form'),
              subtitle: t('openFromClinicalForms', 'The visit has started. Open the form from Clinical forms.'),
            });
            return;
          }
        }
        // Starting a visit relaunches the chart's workspace group, which closes any window the launcher belonged to.
        const launched = await (hasVisit ? launch : launchWorkspace2)('patient-form-entry-workspace', {
          workspaceTitle: form.display,
          form,
          encounterUuid: '',
          additionalProps: enterProps,
        });
        // False when the user kept another form's unsaved changes, so there is no form to scroll.
        if (focusConcept && launched !== false) {
          // A question the form never renders leaves it at the top.
          focusFormQuestion(form, focusConcept).catch(() => undefined);
        }
      } catch (e) {
        showSnackbar({ kind: 'error', title: t('couldNotOpenForm', 'Could not open the form'), subtitle: e?.message });
      } finally {
        opening.current = false;
        setIsOpening(false);
      }
    },
    [activeVisit, launch, mutate, patientUuid, sessionLocation?.uuid, singleRecordForms, t, visitType],
  );

  return { open, isOpening: isOpening || isLoading };
}
