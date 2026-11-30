import { expect } from '@playwright/test';
import { roleStorageState, test } from '../core';

test.use({ storageState: roleStorageState('ia') });

test('An instance administrator sees when flags and adherence were last refreshed', async ({ page }) => {
  await test.step('When I open Flags and adherence', async () => {
    await page.goto('home/act-refresh-flags');
  });

  await test.step('Then I see when ACT Core last refreshed them, and can refresh them now', async () => {
    await expect(page.getByRole('heading', { name: 'Flags and adherence', level: 1 })).toBeVisible();
    await expect(page.getByText(/^Last refreshed /)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Refresh now' })).toBeEnabled();
  });
});
