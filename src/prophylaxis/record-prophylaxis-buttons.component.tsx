import React from 'react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Button, Tag } from '@carbon/react';
import { AddIcon, launchWorkspace2, useConfig, userHasAccess, useSession } from '@openmrs/esm-framework';
import { MayEnterForm, useMayEnterForm } from '../access/may-enter-form';
import { type Config } from '../config-schema';
import { heldBpgStep, useNextSteps } from '../next-steps/next-steps.resource';
import { useOpenFormInVisit } from '../visits/open-form-in-visit';
import { usePrescription } from './prescription.resource';
import { useProphylaxisSummary } from './prophylaxis.resource';
import styles from '../styles/summary-card.scss';

/**
 * Record BPG and Record oral, or only the one for the type prescribed once the summary says which. A clinician, who may
 * change the regimen, keeps both. A held BPG drops only this button: a withheld dose is still recorded from All forms.
 * With no prophylaxis in force, Start prophylaxis opens the consultation at its prophylaxis question, for a user who
 * may record a consultation; anyone else is told the patient needs a prescription. ACT Core counts only a day's first
 * prescription, so on the day of one Start prophylaxis edits it: a consultation in place, an update in its workspace.
 */
export function RecordProphylaxisButtons({ patientUuid }: { patientUuid: string }) {
  const { t } = useTranslation();
  const { prophylaxisCard, nextSteps, clinicianPrivilege, consultations, prophylaxisUpdate } = useConfig<Config>();
  const { user } = useSession();
  const clinician = Boolean(user) && userHasAccess(clinicianPrivilege, user);
  const { open: openForm, isOpening } = useOpenFormInVisit(patientUuid);
  const mayPrescribe = useMayEnterForm(consultations.form);
  const { summary } = useProphylaxisSummary(patientUuid);
  const held = heldBpgStep(useNextSteps(nextSteps.enabled ? patientUuid : null).steps);
  const prescribed = summary?.type;
  const { prescription, isLoading: isLoadingPrescription } = usePrescription(patientUuid, prophylaxisUpdate.concepts);

  const startProphylaxis = () => {
    if (prescription?.day !== dayjs().format('YYYY-MM-DD')) {
      openForm(consultations.form, consultations.concepts.prophylaxis);
    } else if (prescription.encounter.encounterType.uuid === consultations.encounterType) {
      openForm(consultations.form, consultations.concepts.prophylaxis, prescription.encounter.uuid);
    } else {
      launchWorkspace2('act-update-prophylaxis-workspace');
    }
  };

  if (summary?.status === 'none' && mayPrescribe) {
    return (
      <Button
        kind="ghost"
        size="sm"
        renderIcon={(props) => <AddIcon size={16} {...props} />}
        disabled={isOpening || isLoadingPrescription}
        onClick={startProphylaxis}
      >
        {t('startProphylaxis', 'Start prophylaxis')}
      </Button>
    );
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
