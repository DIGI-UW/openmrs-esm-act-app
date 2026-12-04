import { expect } from '@playwright/test';
import dayjs from 'dayjs';
import { type ActRole, e2ePrimaryCareClinic, saveScreeningCounts, settingCounts } from '../commands';
import { roleStorageState, test } from '../core';
import { ScreeningCountsPage } from '../pages';

const monthsAgo = (n: number) => dayjs().subtract(n, 'month');
const randomScreened = () => 20 + Math.floor(Math.random() * 80);

for (const { role, monthBack } of [
  { role: 'cl' as ActRole, monthBack: 2 },
  { role: 'sa' as ActRole, monthBack: 3 },
  { role: 'ia' as ActRole, monthBack: 4 },
]) {
  test.describe(`As ${role}`, () => {
    test.use({ storageState: roleStorageState(role) });

    test(`The ${role} account enters a clinic's screening counts for a month`, async ({ page }) => {
      const screeningPage = new ScreeningCountsPage(page);
      const month = monthsAgo(monthBack);
      const screened = randomScreened();
      const children = Math.floor(screened / 2);
      const adolescents = Math.floor(screened / 4);
      let monthLabel = '';

      await test.step('When I open Screening counts at my clinic and pick a month', async () => {
        await screeningPage.goto();
        await expect(screeningPage.clinic()).toHaveValue(e2ePrimaryCareClinic.uuid);
        await screeningPage.month().selectOption(month.format('YYYY-MM'));
        monthLabel = await screeningPage.month().locator('option:checked').innerText();
        expect(monthLabel).toMatch(new RegExp(`^\\S+ ${month.format('YYYY')}$`));
      });

      await test.step('And I enter school counts that add up and save', async () => {
        await screeningPage.fillSetting('School', {
          Screened: screened,
          'Children 0-9': children,
          'Adolescents 10-19': adolescents,
          'Adults 20+': screened - children - adolescents,
          Female: 5,
          Positive: 2,
        });
        await screeningPage.saveButton().click();
      });

      await test.step('Then the month is saved', async () => {
        await expect(
          page.getByText(`Screening counts for ${e2ePrimaryCareClinic.name}, ${monthLabel} saved`),
        ).toBeVisible();
      });

      await test.step('And the counts are there when the page is opened again', async () => {
        await screeningPage.goto();
        await screeningPage.month().selectOption(month.format('YYYY-MM'));
        await expect(screeningPage.count('School', 'Screened')).toHaveValue(String(screened));
        await expect(screeningPage.count('School', 'Positive')).toHaveValue('2');
        await expect(page.getByText(/Not entered yet/)).toBeHidden();
      });
    });
  });
}

test.describe('As sa', () => {
  test.use({ storageState: roleStorageState('sa') });

  test('A clinic-limited site administrator is offered only their own clinic', async ({ page }) => {
    const screeningPage = new ScreeningCountsPage(page);

    await test.step('When I open Screening counts', async () => {
      await screeningPage.goto();
    });

    await test.step('Then the only clinic offered is mine', async () => {
      await expect(screeningPage.clinic().getByRole('option')).toHaveText([e2ePrimaryCareClinic.name]);
    });
  });
});

test.describe('As cl', () => {
  test.use({ storageState: roleStorageState('cl') });

  test('ACT Core refuses counts for a month that has not started, and the page says why', async ({ page }) => {
    const screeningPage = new ScreeningCountsPage(page);
    const futureMonth = dayjs().add(1, 'year').format('YYYY-MM');

    await test.step('Given the save is sent for a month that has not started', async () => {
      await page.route(/\/actcore\/screeningcounts\?/, (route) =>
        route.request().method() === 'POST'
          ? route.continue({
              url: route
                .request()
                .url()
                .replace(/month=[\d-]+/, `month=${futureMonth}`),
            })
          : route.continue(),
      );
    });

    await test.step('When I enter counts that add up and save', async () => {
      await screeningPage.goto();
      await screeningPage.month().selectOption(monthsAgo(5).format('YYYY-MM'));
      await screeningPage.fillSetting('Community', { Screened: 4, 'Children 0-9': 4 });
      await screeningPage.saveButton().click();
    });

    await test.step("Then the page shows that the counts were not saved, with ACT Core's reason", async () => {
      await expect(page.getByText('Could not save the screening counts')).toBeVisible();
      await expect(page.getByText(`${futureMonth} has not started, so it has no screening counts yet`)).toBeVisible();
    });
  });
});

for (const role of ['cc', 'ga'] as Array<ActRole>) {
  test.describe(`As ${role}`, () => {
    test.use({ storageState: roleStorageState(role) });

    test(`The ${role} account reads a clinic's screening counts but cannot change them`, async ({ api, page }) => {
      const screeningPage = new ScreeningCountsPage(page);
      const month = monthsAgo(role === 'cc' ? 6 : 7);
      const screened = randomScreened();

      await test.step('Given counts were entered for my clinic and a month', async () => {
        await saveScreeningCounts(
          api,
          e2ePrimaryCareClinic.uuid,
          month.format('YYYY-MM'),
          settingCounts('community', screened),
        );
      });

      await test.step('When I open that month', async () => {
        await screeningPage.goto();
        await screeningPage.clinic().selectOption(e2ePrimaryCareClinic.uuid);
        await screeningPage.month().selectOption(month.format('YYYY-MM'));
      });

      await test.step('Then I see the counts, with nothing to edit and no Save', async () => {
        await expect(screeningPage.settingRow('Community')).toContainText(String(screened));
        await expect(screeningPage.countInputs()).toHaveCount(0);
        await expect(screeningPage.saveButton()).toHaveCount(0);
      });
    });
  });
}
