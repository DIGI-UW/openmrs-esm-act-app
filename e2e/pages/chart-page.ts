import { type Page } from '@playwright/test';

export class ChartPage {
  constructor(readonly page: Page) {}

  readonly patientBanner = () => this.page.getByRole('banner', { name: 'patient banner' });
  readonly clinicalFlag = (message: string | RegExp) => this.page.getByRole('button', { name: message });
  readonly workspaceHeading = (name: string) => this.page.getByRole('heading', { name, level: 4 });
  readonly nextStep = (title: string) => this.page.getByRole('listitem').filter({ hasText: title });
  readonly summaryField = (label: string) =>
    this.page
      .locator('dl > div')
      .filter({ has: this.page.getByRole('term').filter({ hasText: new RegExp(`^${label}$`) }) })
      .getByRole('definition');

  async goTo(patientUuid: string) {
    await this.page.goto(`patient/${patientUuid}/chart/Patient Summary`);
  }
}
