import { expect } from '@playwright/test';
import dayjs from 'dayjs';
import { checkByLabel, recordBpgDose, recordBpgPrescription, recordRhdDiagnosis } from '../commands';
import { roleStorageState, test } from '../core';
import { ChartPage } from '../pages';

test.describe('As cl', () => {
  test.use({ storageState: roleStorageState('cl') });

  test('Next steps ask for a consultation and an echo when an RHD diagnosis has neither', async ({
    api,
    page,
    patient,
  }) => {
    const chartPage = new ChartPage(page);

    await test.step('Given a patient with an RHD diagnosis only, when I open their chart', async () => {
      await recordRhdDiagnosis(api, patient.uuid);
      await chartPage.goTo(patient.uuid);
    });

    await test.step('Then Next steps asks for a consultation, as no prophylaxis is prescribed', async () => {
      await expect(chartPage.nextStep('Consultation visit')).toContainText('No prophylaxis prescribed');
    });

    await test.step('And for an echocardiogram, as none is recorded', async () => {
      await expect(chartPage.nextStep('Echocardiogram')).toContainText('No echocardiogram recorded');
    });

    await test.step('And the Prophylaxis card offers to start prophylaxis in a consultation visit', async () => {
      await expect(page.getByRole('button', { name: 'Start prophylaxis' })).toBeVisible();
      await expect(page.getByText('No prophylaxis prescribed yet. Start it in a consultation visit.')).toBeVisible();
      await expect(chartPage.summaryField('Last dose')).toHaveText('--');
    });

    await test.step('When I start prophylaxis, the Consultation Visit form opens at its prophylaxis question', async () => {
      await page.getByRole('button', { name: 'Start prophylaxis' }).click();
      await expect(page.getByRole('banner', { name: 'Workspace header' })).toContainText('Consultation Visit');
      await expect(
        page
          .getByRole('group', { name: 'Secondary Antibiotic Prophylaxis', exact: true })
          .getByRole('combobox')
          .first(),
      ).toBeInViewport();
    });
  });

  test('The Prophylaxis and Consultation cards show the BPG regimen, the next dose due and the next review', async ({
    api,
    page,
    patient,
  }) => {
    const chartPage = new ChartPage(page);
    const doseDay = dayjs().subtract(8, 'day');
    const consultationDay = dayjs().subtract(9, 'day');

    await test.step('Given a patient prescribed BPG every 28 days who had a dose 8 days ago', async () => {
      await recordRhdDiagnosis(api, patient.uuid);
      await recordBpgPrescription(api, patient.uuid, consultationDay);
      await recordBpgDose(api, patient.uuid, doseDay);
    });

    await test.step('When I open their chart', async () => {
      await chartPage.goTo(patient.uuid);
    });

    await test.step('Then the Prophylaxis card shows the regimen, last dose and next due date', async () => {
      await expect(chartPage.summaryField('Type')).toContainText('BPG');
      await expect(chartPage.summaryField('Last dose')).toContainText(doseDay.format('DD-MMM-YYYY'));
      await expect(chartPage.summaryField('Next due')).toContainText(doseDay.add(28, 'day').format('DD-MMM-YYYY'));
    });

    await test.step('And the Consultation visits card shows the next cardiology review six months on', async () => {
      await expect(chartPage.summaryField('Next cardiology review')).toContainText(
        consultationDay.add(6, 'month').format('DD-MMM-YYYY'),
      );
    });

    await test.step('And Next steps no longer asks for a consultation to prescribe prophylaxis', async () => {
      await expect(chartPage.nextStep('Echocardiogram')).toBeVisible();
      await expect(page.getByText('No prophylaxis prescribed')).toBeHidden();
    });
  });
});

test.describe('As cc', () => {
  test.use({ storageState: roleStorageState('cc') });

  test('Recording a BPG dose on the form updates the Prophylaxis card at once', async ({ api, page, patient }) => {
    const chartPage = new ChartPage(page);
    const today = dayjs();

    await test.step('Given a patient prescribed BPG with no dose yet, when I open their chart', async () => {
      await recordRhdDiagnosis(api, patient.uuid);
      await recordBpgPrescription(api, patient.uuid);
      await chartPage.goTo(patient.uuid);
      await expect(chartPage.summaryField('Type')).toContainText('BPG');
      await expect(chartPage.summaryField('Last dose')).toHaveText('--');
    });

    await test.step("When I record today's dose on the BPG Delivery form", async () => {
      await page.getByRole('button', { name: 'Record BPG' }).first().click();
      const injectionDate = page.getByRole('group', { name: 'Date of Injection *' });
      await injectionDate.getByRole('spinbutton', { name: /day/i }).fill(today.format('DD'));
      await injectionDate.getByRole('spinbutton', { name: /month/i }).fill(today.format('MM'));
      await injectionDate.getByRole('spinbutton', { name: /year/i }).fill(today.format('YYYY'));
      await checkByLabel(page.getByRole('radio', { name: '1.2 MU (1,200,000 units)' }));
      await checkByLabel(page.getByRole('checkbox', { name: 'Tolerated without major issue' }));
      await page.getByRole('button', { name: 'Save', exact: true }).click();
    });

    await test.step('Then the Prophylaxis card shows today as the last dose and the next due in 28 days', async () => {
      await expect(chartPage.summaryField('Last dose')).toHaveText('Today');
      await expect(chartPage.summaryField('Next due')).toContainText(today.add(28, 'day').format('DD-MMM-YYYY'));
    });
  });
});
