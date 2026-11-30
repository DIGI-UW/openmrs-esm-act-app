import { expect, type Locator } from '@playwright/test';
import dayjs from 'dayjs';
import { type ActRole, e2ePrimaryCareClinic } from '../commands';
import { roleStorageState, test } from '../core';
import { RunChartsPage } from '../pages';

for (const role of ['cc', 'cl', 'sa', 'ia', 'ga'] as Array<ActRole>) {
  test.describe(`As ${role}`, () => {
    test.use({ storageState: roleStorageState(role) });

    test(`The ${role} account sees a clinic's run chart, one point per month`, async ({ page }) => {
      const runChartsPage = new RunChartsPage(page);

      await test.step('When I open the Total registrants run chart for my clinic, by month, for a quarter', async () => {
        await runChartsPage.goto({
          metric: 'total_registrants',
          clinic: e2ePrimaryCareClinic.uuid,
          from: '2026-01-01',
          to: '2026-03-31',
          points: 'month',
        });
      });

      await test.step('Then the chart is titled for my clinic and lists one point for each month', async () => {
        await expect(
          page.getByRole('heading', { name: `Total registrants, ${e2ePrimaryCareClinic.name}` }),
        ).toBeVisible();
        await expect(runChartsPage.pointRows()).toHaveCount(3);
        await expect(runChartsPage.pointRows().getByRole('rowheader')).toHaveText([
          'Month to 31-Jan-2026',
          'Month to 28-Feb-2026',
          'Month to 31-Mar-2026',
        ]);
        await expect(runChartsPage.pointRows().getByRole('cell')).toHaveText([/^\d+$/, /^\d+$/, /^\d+$/]);
      });
    });
  });
}

test.describe('As cl', () => {
  test.use({ storageState: roleStorageState('cl') });

  test('This month’s Total registrants point ends today and counts a patient registered today', async ({
    page,
    patient,
  }) => {
    const runChartsPage = new RunChartsPage(page);
    const today = dayjs();

    await test.step('Given a patient registered today at my clinic, when I open its run chart by month', async () => {
      await runChartsPage.goto({ metric: 'total_registrants', clinic: e2ePrimaryCareClinic.uuid, points: 'month' });
    });

    await test.step('Then this month’s point is above last month’s', async () => {
      const thisMonth = runChartsPage.pointRows().last();
      const lastMonth = runChartsPage.pointRows().nth(-2);
      const total = async (row: Locator) => Number((await row.getByRole('cell').textContent()).replace(/\D/g, ''));
      await expect(thisMonth.getByRole('rowheader')).toHaveText(`Month to ${today.format('DD-MMM-YYYY')}`);
      expect(await total(thisMonth)).toBeGreaterThan(await total(lastMonth));
    });
  });

  test('A range too long to chart is refused, and the page says why', async ({ page }) => {
    const runChartsPage = new RunChartsPage(page);

    await test.step('When I ask for weekly points since 1990', async () => {
      await runChartsPage.goto({ points: 'week', from: '1990-01-01' });
    });

    await test.step("Then the run chart is not drawn and ACT Core's reason is shown", async () => {
      await expect(runChartsPage.error()).toContainText(
        /The range has \d+ points; at most 1000 can be charted, so shorten it or ask for longer periods/,
      );
      await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
    });
  });

  test('A clinic that does not exist is refused, and the page says why', async ({ page }) => {
    const runChartsPage = new RunChartsPage(page);
    const unknownClinic = '11111111-1111-1111-1111-111111111111';

    await test.step('When I ask for the run chart of an unknown clinic', async () => {
      await runChartsPage.goto({ clinic: unknownClinic });
    });

    await test.step("Then the run chart is not drawn and ACT Core's reason is shown", async () => {
      await expect(runChartsPage.error()).toContainText(`No location has the uuid ${unknownClinic}`);
    });
  });
});
