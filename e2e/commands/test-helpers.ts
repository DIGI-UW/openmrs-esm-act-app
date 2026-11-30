import { expect, type Locator } from '@playwright/test';

/** Ticks a Carbon checkbox or radio, whose label covers the input, by clicking that label. */
export async function checkByLabel(input: Locator) {
  const id = await input.getAttribute('id');
  await input.page().locator(`label[for="${id}"]`).click();
  await expect(input).toBeChecked();
}
