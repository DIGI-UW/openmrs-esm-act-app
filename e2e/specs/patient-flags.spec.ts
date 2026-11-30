import { expect } from '@playwright/test';
import { type ActRole, recordRhdDiagnosis, waitForFlagRaised } from '../commands';
import { roleStorageState, test } from '../core';
import { ChartPage } from '../pages';

const flagMessage = 'Secondary antibiotic prophylaxis not recorded for the RHD or ARF diagnosis';
const flagName = 'RHD prophylaxis not prescribed';

test.beforeEach(async ({ api, patient }) => {
  await recordRhdDiagnosis(api, patient.uuid);
  await waitForFlagRaised(api, patient.uuid, flagName);
});

test.describe('As cl', () => {
  test.use({ storageState: roleStorageState('cl') });

  test('Dismiss a raised Critical data flag from the patient banner', async ({ page, patient }) => {
    const chartPage = new ChartPage(page);

    await test.step('Given a patient whose RHD diagnosis has no prophylaxis prescribed, when I open their chart', async () => {
      await chartPage.goTo(patient.uuid);
    });

    await test.step('Then the banner shows the raised flag', async () => {
      await expect(chartPage.patientBanner()).toContainText(patient.fullName);
      await expect(chartPage.clinicalFlag(flagMessage)).toBeVisible();
    });

    await test.step('When I open the flag, I see what data is missing', async () => {
      await chartPage.clinicalFlag(flagMessage).click();
      await expect(chartPage.workspaceHeading(flagName)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Open Consultation Visit' })).toBeVisible();
    });

    await test.step('And when I dismiss it and confirm', async () => {
      await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
      await page.getByRole('button', { name: 'Dismiss flag' }).click();
    });

    await test.step('Then I see that the flag was dismissed and it leaves the banner', async () => {
      await expect(page.getByText('Flag dismissed')).toBeVisible();
      await expect(chartPage.clinicalFlag(flagMessage)).toBeHidden();
    });

    await test.step('And it stays dismissed when the chart is opened again', async () => {
      await chartPage.goTo(patient.uuid);
      await expect(chartPage.patientBanner()).toContainText(patient.fullName);
      await expect(page.getByRole('heading', { name: 'Next steps for this visit' })).toBeVisible();
      await expect(chartPage.clinicalFlag(flagMessage)).toBeHidden();
    });
  });
});

const dismissByRole: Array<{ role: ActRole; canDismiss: boolean }> = [
  { role: 'cc', canDismiss: true },
  { role: 'dc', canDismiss: false },
  { role: 'sa', canDismiss: true },
  { role: 'ia', canDismiss: true },
  { role: 'ga', canDismiss: false },
];

for (const { role, canDismiss } of dismissByRole) {
  test.describe(`As ${role}`, () => {
    test.use({ storageState: roleStorageState(role) });

    test(`The ${role} account sees the raised flag and ${canDismiss ? 'can' : 'cannot'} dismiss it`, async ({
      page,
      patient,
    }) => {
      const chartPage = new ChartPage(page);

      await test.step('When I open the flag from the patient banner', async () => {
        await chartPage.goTo(patient.uuid);
        await chartPage.clinicalFlag(flagMessage).click();
        await expect(chartPage.workspaceHeading(flagName)).toBeVisible();
      });

      await test.step(`Then the Dismiss button is ${canDismiss ? 'shown' : 'not shown'}`, async () => {
        await expect(page.getByText(/Open for \d+ days?/)).toBeVisible();
        await expect(page.getByRole('button', { name: 'Dismiss', exact: true })).toHaveCount(canDismiss ? 1 : 0);
      });
    });
  });
}
