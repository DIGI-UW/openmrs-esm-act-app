import { expect } from '@playwright/test';
import { type ActRole, apiAs, deletePatient, e2eUsers, generateActPatient } from '../commands';
import { roleStorageState, test } from '../core';
import { ChartPage, LogsPage } from '../pages';

for (const role of ['sa', 'ia', 'ga'] as Array<ActRole>) {
  test.describe(`As ${role}`, () => {
    test.use({ storageState: roleStorageState(role) });

    test(`The ${role} account finds a registration in the activity log by user and action`, async ({
      api,
      page,
      playwright,
    }) => {
      const logsPage = new LogsPage(page);
      const dataClerk = await apiAs(playwright, e2eUsers.dc.username);
      const patient = await generateActPatient(dataClerk);

      try {
        await test.step('Given the data clerk registered a patient, when I open the activity log', async () => {
          await logsPage.goto();
        });

        await test.step('And filter it to registrations by the data clerk', async () => {
          await logsPage.userFilter().fill(e2eUsers.dc.username);
          await logsPage.actionFilter().selectOption({ label: 'Registered a patient' });
        });

        await test.step('Then that registration is listed, with the patient and the clerk', async () => {
          const entry = logsPage.rows().filter({ hasText: patient.identifier });
          await expect(entry).toHaveCount(1);
          await expect(entry).toContainText(patient.fullName);
          await expect(entry).toContainText(e2eUsers.dc.username);
          await expect(entry).toContainText(/Registered\s*a patient/);
        });

        await test.step('And no other action is listed under that filter', async () => {
          await expect(logsPage.rows().filter({ hasNotText: /Registered/ })).toHaveCount(0);
        });
      } finally {
        await deletePatient(api, patient.uuid);
        await dataClerk.dispose();
      }
    });
  });
}

test.describe('As sa', () => {
  test.use({ storageState: roleStorageState('sa') });

  test('The reads log lists a chart a community clinician opened, filtered by user and patient', async ({
    browser,
    page,
    patient,
  }) => {
    const logsPage = new LogsPage(page);

    await test.step('Given the community clinician opened the patient’s chart', async () => {
      const context = await browser.newContext({ storageState: roleStorageState('cc') });
      const clinicianPage = await context.newPage();
      const chartPage = new ChartPage(clinicianPage);
      await chartPage.goTo(patient.uuid);
      await expect(chartPage.patientBanner()).toContainText(patient.fullName);
      await context.close();
    });

    await test.step('When I open Patients opened and filter by the clinician and the patient’s ACT ID', async () => {
      await logsPage.goto();
      await logsPage.tab(/Patients opened/).click();
      await logsPage.userFilter().fill(e2eUsers.cc.username);
      await logsPage.patientFilter().fill(patient.identifier);
    });

    await test.step('Then the read is listed with the patient and the clinician', async () => {
      await expect(logsPage.rows()).toHaveCount(1);
      await expect(logsPage.rows().first()).toContainText(patient.fullName);
      await expect(logsPage.rows().first()).toContainText(e2eUsers.cc.username);
    });
  });
});
