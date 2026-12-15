import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Tag } from '@carbon/react';
import { AddIcon, launchWorkspace2, useConfig, userHasAccess, useSession } from '@openmrs/esm-framework';
import { MayEnterForm, useFormDefinition, useMayEnterForm } from '../access/may-enter-form';
import { type Config } from '../config-schema';
import { heldBpgStep, useNextSteps } from '../next-steps/next-steps.resource';
import { useServerNow } from '../server-now';
import { useOpenFormInVisit } from '../visits/open-form-in-visit';
import { usePrescription } from './prescription.resource';
import { useProphylaxisSummary } from './prophylaxis.resource';
import { useMayUpdateProphylaxis } from './update-prophylaxis.component';
import styles from '../styles/summary-card.scss';

/**
 * Record BPG and Record oral, or only the one for the type prescribed once the summary says which. A clinician, who may
 * change the regimen, keeps both. A held BPG drops only this button: a withheld dose is still recorded from All forms.
 * With no prophylaxis in force, Start prophylaxis opens the consultation at its prophylaxis question, for a user who
 * may record a consultation; anyone else is told the patient needs a prescription. ACT Core counts only a day's first
 * prescription, so on the server's day of one Start prophylaxis edits it: a consultation in place, an update in its
 * workspace, which also needs the user to hold the update's privilege.
 */
export function RecordProphylaxisButtons({ patientUuid }: { patientUuid: string }) {
  const { t } = useTranslation();
  const { prophylaxisCard, nextSteps, clinicianPrivilege, consultations, prophylaxisUpdate } = useConfig<Config>();
  const { user } = useSession();
  const clinician = Boolean(user) && userHasAccess(clinicianPrivilege, user);
  const { open: openForm, isOpening } = useOpenFormInVisit(patientUuid);
  const mayPrescribe = useMayEnterForm(consultations.form);
  const { isLoading: isLoadingForm } = useFormDefinition(consultations.form);
  const { may: mayUpdate, isLoading: isLoadingUpdateType } = useMayUpdateProphylaxis();
  const { summary } = useProphylaxisSummary(patientUuid);
  const held = heldBpgStep(useNextSteps(nextSteps.enabled ? patientUuid : null).steps);
  const prescribed = summary?.type;
  const {
    prescription,
    error: prescriptionError,
    isLoading: isLoadingPrescription,
  } = usePrescription(patientUuid, prophylaxisUpdate.concepts);
  const {
    now,
    error: nowError,
    isLoading: isLoadingNow,
  } = useServerNow(summary?.status === 'none' && mayPrescribe && prescription?.day ? patientUuid : null);
  const recordedToday = now && prescription?.day === now.slice(0, 10) ? prescription : null;
  const toUpdate = recordedToday !== null && recordedToday.encounter.encounterType.uuid !== consultations.encounterType;

  const startProphylaxis = () => {
    if (!recordedToday) {
      openForm(consultations.form, consultations.concepts.prophylaxis);
    } else if (!toUpdate) {
      openForm(consultations.form, consultations.concepts.prophylaxis, recordedToday.encounter.uuid);
    } else {
      launchWorkspace2('act-update-prophylaxis-workspace');
    }
  };

  // Without the update's privilege, the server's day decides between Start and Needs prescription.
  if (summary?.status === 'none' && isLoadingNow && !mayUpdate) {
    return null;
  }
  if (summary?.status === 'none' && mayPrescribe && (!toUpdate || mayUpdate)) {
    return (
      <Button
        kind="ghost"
        size="sm"
        renderIcon={(props) => <AddIcon size={16} {...props} />}
        disabled={
          isOpening || isLoadingPrescription || isLoadingNow || Boolean(prescriptionError || (nowError && !now))
        }
        onClick={startProphylaxis}
      >
        {t('startProphylaxis', 'Start prophylaxis')}
      </Button>
    );
  }
  // Who may start it is not known yet, so neither the button nor Needs prescription shows.
  if (summary?.status === 'none' && (isLoadingForm || (toUpdate && isLoadingUpdateType))) {
    return null;
  }
  if (summary?.status === 'none') {
    return (
      <span className={styles.needsPrescription} data-testid="needs-prescription">
        {t('needsPrescription', 'Needs prescription')}
      </span>
    );
  }
  const buttons = [
    { type: 'BPG', label: t('recordBpg', 'Record BPG'), form: prophylaxisCard.bpgForm },
    { type: 'Oral', label: t('recordOral', 'Record oral'), form: prophylaxisCard.oralForm },
  ].filter((button) => clinician || !prescribed || button.type === prescribed);

  return (
    <div className={styles.actions}>
      {buttons.map(({ type, label, form }) =>
        type === 'BPG' && held ? (
          <span key={form} title={held.reason} data-testid="bpg-on-hold">
            <Tag type="red" size="sm">
              {t('bpgOnHold', 'BPG on hold')}
            </Tag>
          </span>
        ) : (
          <MayEnterForm key={form} formUuid={form}>
            <Button
              kind="ghost"
              size="sm"
              renderIcon={(props) => <AddIcon size={16} {...props} />}
              disabled={isOpening}
              onClick={() => openForm(form)}
            >
              {label}
            </Button>
          </MayEnterForm>
        ),
      )}
    </div>
  );
}
