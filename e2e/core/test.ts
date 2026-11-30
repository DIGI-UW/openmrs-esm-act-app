import { type APIRequestContext, test as base } from '@playwright/test';
import { api } from '../fixtures';
import { type ActRole, type Patient, deletePatient, generateActPatient } from '../commands';

export interface CustomTestFixtures {
  patient: Patient;
}

export interface CustomWorkerFixtures {
  api: APIRequestContext;
}

/** The signed-in state of the suite's account for an ACT role, written by the global setup. */
export const roleStorageState = (role: ActRole) => `e2e/storageState-${role}.json`;

export const test = base.extend<CustomTestFixtures, CustomWorkerFixtures>({
  api: [api, { scope: 'worker' }],

  patient: async ({ api }, use) => {
    const patient = await generateActPatient(api);
    await use(patient);
    await deletePatient(api, patient.uuid);
  },
});
