import { expect } from '@playwright/test';
import { type ActRole, recordRhdDiagnosis } from '../commands';
import { roleStorageState, test } from '../core';
import { ChartPage, RegistryPage } from '../pages';

for (const role of ['cc', 'cl', 'sa', 'ga'] as Array<ActRole>) {
  test.describe(`As ${role}`, () => {
    test.use({ storageState: roleStorageState(role) });

    test(`The ${role} account finds a patient with an RHD diagnosis on the Registry and opens their chart`, async ({
      api,
      page,
      patient,
    }) => {
      const registryPage = new RegistryPage(page);

      await test.step('Given a patient at my clinic was diagnosed with RHD stage B', async () => {
        await recordRhdDiagnosis(api, patient.uuid);
      });

      await test.step('When I open the Registry and search for their ACT ID', async () => {
        await registryPage.goto();
        await registryPage.search().fill(patient.identifier);
      });

      await test.step('Then the patient is listed with their diagnosis, RHD stage B', async () => {
        await expect(registryPage.patientRow(patient.identifier)).toHaveCount(1);
        await expect(registryPage.patientRow(patient.identifier)).toContainText(patient.fullName);
        await expect(
          registryPage.patientRow(patient.identifier).getByRole('cell', { name: 'RHD B', exact: true }),
        ).toBeVisible();
      });

      await test.step('And the raised flag for the missing prophylaxis', async () => {
        // The page reads the flag lists once, and ACT Core joins a patient saved during a full refresh after it.
        await expect(async () => {
          await registryPage.goto();
          await registryPage.search().fill(patient.identifier);
          await expect(registryPage.patientRow(patient.identifier)).toHaveCount(1);
          expect(await registryPage.patientRow(patient.identifier).textContent()).toContain(
            'RHD prophylaxis not prescribed',
          );
        }).toPass({ timeout: 60 * 1000 });
      });

      await test.step('And their name opens their chart', async () => {
        await registryPage.patientRow(patient.identifier).getByRole('link', { name: patient.fullName }).click();
        await expect(new ChartPage(page).patientBanner()).toContainText(patient.fullName);
      });
    });
  });
}
