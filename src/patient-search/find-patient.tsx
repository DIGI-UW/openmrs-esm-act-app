import React, { useState } from 'react';
import { useConfig } from '@openmrs/esm-framework';
import { type Config } from '../config-schema';
import { PatientSearchPanel } from './patient-search-panel.component';

/** Find a patient: when `inPanel`, call `open` and render `panel`; otherwise link to `url`. */
export function useFindPatient() {
  const { quickActions } = useConfig<Config>();
  const [open, setOpen] = useState(false);
  return {
    inPanel: quickActions.findPatientInPanel,
    url: quickActions.findPatientUrl,
    open: () => setOpen(true),
    panel: open ? <PatientSearchPanel onClose={() => setOpen(false)} /> : null,
  };
}
