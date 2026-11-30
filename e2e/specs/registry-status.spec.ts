import { expect } from '@playwright/test';
import { roleStorageState, test } from '../core';
import { ChartPage, UpdatePatientStatusPage } from '../pages';

test.use({ storageState: roleStorageState('cl') });

test('A newly registered patient is active in the registry, and recording their death ends it', async ({
  api,
  page,
  patient,
}) => {
  const chartPage = new ChartPage(page);
  const statusPage = new UpdatePatientStatusPage(page);

  await test.step('Given a patient just registered, when I open Update patient status from their chart', async () => {
    await chartPage.goTo(patient.uuid);
    await statusPage.open();
  });

  await test.step('Then their registry status is Active, as ACT Core enrolled them on registration', async () => {
    await expect(statusPage.currentStatus()).toHaveText('Active');
  });

  await test.step('When I record that they died, with a cause', async () => {
    await statusPage.status().selectOption('Deceased');
    await statusPage.causeOfDeath().selectOption('Heart failure');
    await statusPage.saveButton().click();
  });

  await test.step('Then the status is saved', async () => {
    await expect(page.getByText('Patient status updated')).toBeVisible();
  });

  await test.step('And the registry enrolment has ended in the Deceased state', async () => {
    await expect(async () => {
      const res = await api.get(
        `programenrollment?patient=${patient.uuid}&v=custom:(program:(name),dateCompleted,states:(state:(concept:(display))))`,
      );
      expect(res.ok()).toBeTruthy();
      const registry = (await res.json()).results.find(
        (e: { program: { name: string } }) => e.program.name === 'RHD Registry',
      );
      expect(registry?.dateCompleted).toBeTruthy();
      const states: Array<{ state: { concept: { display: string } } }> = registry.states;
      expect(states.map((s) => s.state.concept.display)).toContainEqual(expect.stringMatching(/Deceased/));
    }).toPass({ timeout: 40 * 1000 });
  });

  await test.step('And the chart shows the patient as deceased', async () => {
    await chartPage.goTo(patient.uuid);
    await expect(chartPage.patientBanner()).toContainText('Deceased');
    await statusPage.open();
    await expect(statusPage.currentStatus()).toHaveText(/Deceased/);
  });
});
