import { type Page } from '@playwright/test';

export class RegistryPage {
  constructor(readonly page: Page) {}

  readonly search = () => this.page.getByRole('searchbox', { name: 'Search by name, ACT ID or alternate ID' });
  readonly patientRow = (actId: string) =>
    this.page.getByRole('main').getByRole('table').getByRole('row').filter({ hasText: actId });

  async goto() {
    await this.page.goto('home/act-registry');
  }
}
