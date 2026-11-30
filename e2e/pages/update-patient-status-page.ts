import { type Page } from '@playwright/test';

export class UpdatePatientStatusPage {
  constructor(readonly page: Page) {}

  readonly currentStatus = () =>
    this.page
      .locator('div, dl')
      .filter({ has: this.page.getByRole('term').filter({ hasText: /^Current status$/ }) })
      .last()
      .getByRole('definition');
  readonly status = () => this.page.getByRole('combobox', { name: 'Status' });
  readonly causeOfDeath = () => this.page.getByRole('combobox', { name: 'Cause of death' });
  readonly saveButton = () => this.page.getByRole('button', { name: 'Save', exact: true });

  async open() {
    await this.page.getByRole('button', { name: 'Actions' }).click();
    await this.page.getByRole('menuitem', { name: 'Update patient status' }).click();
  }
}
