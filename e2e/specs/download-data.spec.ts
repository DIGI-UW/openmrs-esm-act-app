import { expect } from '@playwright/test';
import dayjs from 'dayjs';
import {
  checkByLabel,
  concepts,
  e2ePrimaryCareClinic,
  e2eUsers,
  personAttributeTypes,
  recordBpgDose,
  recordBpgPrescription,
  recordRhdDiagnosis,
} from '../commands';
import { roleStorageState, test } from '../core';
import { DownloadPage, LogsPage } from '../pages';

test.beforeEach(async ({ api, patient }) => {
  await recordRhdDiagnosis(api, patient.uuid);
  await recordBpgPrescription(api, patient.uuid);
  await recordBpgDose(api, patient.uuid);
});

test.describe('As cl', () => {
  test.use({ storageState: roleStorageState('cl') });

  test('A clinician downloads a form with patient names, and the download is logged', async ({
    browser,
    page,
    patient,
  }) => {
    const downloadPage = new DownloadPage(page);
    let csv: { filename: string; lines: Array<string> };
    let downloadedAt: dayjs.Dayjs;

    await test.step('When I download BPG Delivery for my clinic with the family name', async () => {
      await downloadPage.goto();
      await checkByLabel(downloadPage.form('BPG Delivery'));
      await downloadPage.primaryCareClinic().selectOption({ label: e2ePrimaryCareClinic.name });
      await checkByLabel(downloadPage.patientField('Family name'));
      csv = await downloadPage.download();
      downloadedAt = dayjs();
    });

    await test.step("Then the CSV has the patient's BPG dose, with their ACT ID and family name", async () => {
      expect(csv.filename).toMatch(/^bpg-delivery-.*\.csv$/);
      expect(csv.lines[0]).toMatch(/^ACT ID,Family name,Sex,Age,Form date,Location,Date of Injection/);
      const row = csv.lines.find((line) => line.startsWith(`${patient.identifier},`));
      expect(row, `a row for ${patient.identifier}`).toBeTruthy();
      expect(row).toContain(`${patient.familyName},M,`);
      expect(row).toContain(e2ePrimaryCareClinic.name);
    });

    await test.step('And the site administrator finds the download in the Downloads log', async () => {
      const context = await browser.newContext({ storageState: roleStorageState('sa') });
      const logsPage = new LogsPage(await context.newPage());
      await logsPage.goto();
      await logsPage.tab(/Downloads/).click();
      await logsPage.userFilter().fill(e2eUsers.cl.username);
      const times = [-1, 0].map((minutes) => downloadedAt.add(minutes, 'minute').format('hh:mm[\\s]A')).join('|');
      const entry = logsPage.rows().first();
      await expect(entry).toContainText(new RegExp(`Today, (${times})`));
      await expect(entry).toContainText('BPG Delivery');
      await expect(entry).toContainText(e2eUsers.cl.username);
      await expect(entry.getByRole('cell').nth(5)).toHaveText(String(csv.lines.length - 1));
      await context.close();
    });
  });
});

test.describe('As ia', () => {
  test.use({ storageState: roleStorageState('ia') });

  test('An instance administrator downloads without names or other identifiers', async ({ page, patient }) => {
    const downloadPage = new DownloadPage(page);

    await test.step('When I open Download data, no name, birth date, ID or phone field is offered', async () => {
      await downloadPage.goto();
      await expect(page.getByText(/The download comes without names, birth dates, ID numbers or phones/)).toBeVisible();
      for (const field of ['Given name', 'Family name', 'Birth date', 'ID numbers', 'Phone numbers']) {
        await expect(downloadPage.patientField(field)).toHaveCount(0);
      }
      await expect(downloadPage.patientField('Sex')).toBeVisible();
    });

    await test.step('Then the BPG Delivery CSV has the patient by ACT ID only', async () => {
      await checkByLabel(downloadPage.form('BPG Delivery'));
      await downloadPage.primaryCareClinic().selectOption({ label: e2ePrimaryCareClinic.name });
      const csv = await downloadPage.download();
      expect(csv.lines[0]).toMatch(/^ACT ID,Sex,Age,Form date/);
      const row = csv.lines.find((line) => line.startsWith(`${patient.identifier},`));
      expect(row, `a row for ${patient.identifier}`).toBeTruthy();
      expect(row).not.toContain(patient.familyName);
    });
  });
});

test.describe('As ga', () => {
  test.use({ storageState: roleStorageState('ga') });

  test('A global administrator downloads only patients who opted in to research', async ({ api, page, patient }) => {
    const downloadPage = new DownloadPage(page);

    await test.step('When I pick BPG Delivery for E2E Health Centre before the patient has opted in', async () => {
      await downloadPage.goto();
      await expect(page.getByText(/Only the patients who opted in to research/)).toBeVisible();
      await checkByLabel(downloadPage.form('BPG Delivery'));
      await downloadPage.primaryCareClinic().selectOption({ label: e2ePrimaryCareClinic.name });
    });

    await test.step('Then its CSV leaves the patient out', async () => {
      const lines = await downloadPage.downloadLines();
      expect(lines.find((line) => line.startsWith(`${patient.identifier},`))).toBeUndefined();
    });

    await test.step('And the patient then says Yes to research', async () => {
      const res = await api.post(`person/${patient.uuid}/attribute`, {
        data: { attributeType: personAttributeTypes.researchOptIn, value: concepts.yes },
      });
      expect(res.ok()).toBeTruthy();
    });

    await test.step('Then the CSV has the patient by ACT ID, without their name', async () => {
      const csv = await downloadPage.download();
      expect(csv.lines[0]).toMatch(/^ACT ID,Sex,Age,Form date/);
      const row = csv.lines.find((line) => line.startsWith(`${patient.identifier},`));
      expect(row, `a row for ${patient.identifier}`).toBeTruthy();
      expect(row).not.toContain(patient.familyName);
    });
  });
});
