import { expect } from '@playwright/test';
import dayjs from 'dayjs';
import { type ActRole, e2ePrimaryCareClinic, saveScreeningCounts, settingCounts } from '../commands';
import { roleStorageState, test } from '../core';
import { DashboardPage } from '../pages';

for (const { role, monthBack } of [
  { role: 'cc' as ActRole, monthBack: 11 },
  { role: 'cl' as ActRole, monthBack: 8 },
  { role: 'sa' as ActRole, monthBack: 9 },
  { role: 'ga' as ActRole, monthBack: 10 },
  { role: 'ia' as ActRole, monthBack: 12 },
]) {
  test.describe(`As ${role}`, () => {
    test.use({ storageState: roleStorageState(role) });

    test(`The ${role} account sees a clinic's screening counts for a month on the Dashboard`, async ({ api, page }) => {
      const dashboardPage = new DashboardPage(page);
      const month = dayjs().subtract(monthBack, 'month');
      const school = 30 + Math.floor(Math.random() * 30);
      const community = 10 + Math.floor(Math.random() * 10);
      let monthLabel = '';

      await test.step('Given school and community counts were entered for my clinic and a month', async () => {
        await saveScreeningCounts(api, e2ePrimaryCareClinic.uuid, month.format('YYYY-MM'), {
          ...settingCounts('school', school),
          ...settingCounts('community', community),
          ...settingCounts('facility', 0),
          facility_positive: 0,
        });
      });

      await test.step('When I open the Dashboard for my clinic and that month only', async () => {
        await dashboardPage.goto();
        await dashboardPage.primaryCareClinic().selectOption({ label: e2ePrimaryCareClinic.name });
        await dashboardPage.screeningCountsTab().click();
        await dashboardPage.from().selectOption(month.format('YYYY-MM'));
        await dashboardPage.to().selectOption(month.format('YYYY-MM'));
        monthLabel = await dashboardPage.to().locator('option:checked').innerText();
        expect(monthLabel).toMatch(new RegExp(`^\\S+ ${month.format('YYYY')}$`));
      });

      await test.step('Then it shows the month entered and the totals of what was entered', async () => {
        const panel = dashboardPage.screeningCountsPanel();
        await expect(panel).toContainText(`Monthly counts, ${e2ePrimaryCareClinic.name}, ${monthLabel}`);
        await expect(panel).toContainText('Counts entered for every month in the period');
        await expect(panel).toContainText(new RegExp(`Screened\\s*${school + community}\\s*Female`));
        await expect(panel).toContainText(/Female\s*\d+%\s*Positive\s*2\s*Result/);
        await expect(panel).toContainText(new RegExp(`School\\s*${school}\\s*\\d{1,3}%`));
        await expect(panel).toContainText(new RegExp(`Community\\s*${community}\\s*\\d{1,3}%`));
      });
    });
  });
}
