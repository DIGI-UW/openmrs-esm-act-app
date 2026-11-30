import { expect } from '@playwright/test';
import dayjs from 'dayjs';
import { type ActRole, type Study, createStudy, getStudyByName, personAttributeTypes, retireStudy } from '../commands';
import { roleStorageState, test } from '../core';
import { ResearchPage, StudiesPage } from '../pages';

const uniqueName = (label: string) => `E2E ${label} ${Date.now().toString(36)}${test.info().workerIndex}`;

test.describe('As cl', () => {
  test.use({ storageState: roleStorageState('cl') });

  let createdNames: Array<string> = [];

  test.afterEach(async ({ api }) => {
    for (const name of createdNames) {
      const study = await getStudyByName(api, name);
      if (study) {
        await retireStudy(api, study.uuid);
      }
    }
    createdNames = [];
  });

  test('Create a study and rename it', async ({ page }) => {
    const studiesPage = new StudiesPage(page);
    const name = uniqueName('Study');
    const renamed = `${name} renamed`;
    createdNames.push(name, renamed);

    await test.step('When I create a study on the Studies page', async () => {
      await studiesPage.goto();
      await studiesPage.createStudyButton().click();
      await studiesPage.studyNameInput().fill(name);
      await studiesPage.saveButton().click();
    });

    await test.step('Then it is saved and listed with no participants', async () => {
      await expect(page.getByText('Study saved')).toBeVisible();
      await expect(studiesPage.studyRow(name).getByRole('cell')).toHaveText([name, '0', '0', /.*/]);
    });

    await test.step('When I rename it', async () => {
      await studiesPage.studyRow(name).getByRole('button', { name: 'Rename study' }).click();
      await studiesPage.studyNameInput().fill(renamed);
      await studiesPage.saveButton().click();
    });

    await test.step('Then the list shows the new name and not the old one', async () => {
      await expect(studiesPage.studyRow(renamed)).toBeVisible();
      await expect(studiesPage.studyRow(name)).toHaveCount(0);
    });
  });

  test.describe('Study enrolment', () => {
    let study: Study;

    test.beforeEach(async ({ api }) => {
      const name = uniqueName('Enrolment Study');
      study = await createStudy(api, name);
      createdNames.push(name);
    });

    test('Enrol a consenting patient who said Yes to research', async ({ page, patient }) => {
      const researchPage = new ResearchPage(page);

      await test.step('Given a patient with registry consent, when they say Yes to research', async () => {
        await researchPage.goTo(patient.uuid);
        await expect(researchPage.addParticipationButton()).toBeDisabled();
        await researchPage.researchAnswer().selectOption('Yes');
        await expect(researchPage.addParticipationButton()).toBeEnabled();
      });

      await test.step('And I add their participation in the study', async () => {
        await researchPage.addParticipationButton().click();
        await researchPage.study().selectOption(study.name);
        await researchPage.studyId().fill('E2E-001');
        await researchPage.fillEnrollmentDate(dayjs());
        await researchPage.saveButton().click();
      });

      await test.step('Then the participation is saved and listed as Active', async () => {
        await expect(page.getByText('Participation saved')).toBeVisible();
        const row = page.getByRole('row').filter({ hasText: study.name });
        await expect(row).toContainText('E2E-001');
        await expect(row).toContainText('Active');
      });
    });

    test('ACT Core refuses an enrolment once the patient has withdrawn their Yes to research', async ({
      api,
      page,
      patient,
    }) => {
      const researchPage = new ResearchPage(page);

      await test.step('Given I am adding a participation for a patient who said Yes', async () => {
        await researchPage.goTo(patient.uuid);
        await researchPage.researchAnswer().selectOption('Yes');
        await researchPage.addParticipationButton().click();
        await researchPage.study().selectOption(study.name);
        await researchPage.studyId().fill('E2E-002');
        await researchPage.fillEnrollmentDate(dayjs());
      });

      await test.step('When their answer is taken back elsewhere before I save', async () => {
        const res = await api.get(`person/${patient.uuid}/attribute?v=custom:(uuid,attributeType:(uuid))`);
        const optIn = (await res.json()).results.find(
          (a: { attributeType: { uuid: string } }) => a.attributeType.uuid === personAttributeTypes.researchOptIn,
        );
        expect(optIn, 'the research answer the page saved').toBeTruthy();
        const removed = await api.delete(`person/${patient.uuid}/attribute/${optIn.uuid}`);
        expect(removed.ok()).toBeTruthy();
        await researchPage.saveButton().click();
      });

      await test.step('Then the save is refused with ACT Core’s reason', async () => {
        await expect(page.getByText('Could not save the participation')).toBeVisible();
        await expect(
          page.getByText(/The patient has not said they would like to be considered for research/),
        ).toBeVisible();
        await expect(page.getByText('Participation saved')).toBeHidden();
      });
    });
  });
});

const studyRights: Array<{ role: ActRole; canManage: boolean }> = [
  { role: 'cc', canManage: false },
  { role: 'sa', canManage: true },
  { role: 'ia', canManage: true },
  { role: 'ga', canManage: false },
];

for (const { role, canManage } of studyRights) {
  test.describe(`As ${role}`, () => {
    test.use({ storageState: roleStorageState(role) });

    test(`The ${role} account sees the studies and ${canManage ? 'can' : 'cannot'} create or rename them`, async ({
      api,
      page,
    }) => {
      const studiesPage = new StudiesPage(page);
      const study = await createStudy(api, uniqueName('Listed Study'));

      try {
        await test.step('When I open the Studies page', async () => {
          await studiesPage.goto();
        });

        await test.step('Then I see the study in the list', async () => {
          await expect(studiesPage.studyRow(study.name)).toBeVisible();
        });

        await test.step(`And Create study and Rename study are ${canManage ? 'offered' : 'not offered'}`, async () => {
          await expect(studiesPage.createStudyButton()).toHaveCount(canManage ? 1 : 0);
          await expect(studiesPage.studyRow(study.name).getByRole('button', { name: 'Rename study' })).toHaveCount(
            canManage ? 1 : 0,
          );
        });
      } finally {
        await retireStudy(api, study.uuid);
      }
    });
  });
}
