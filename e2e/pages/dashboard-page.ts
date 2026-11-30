import { type Page } from '@playwright/test';

export class DashboardPage {
  constructor(readonly page: Page) {}

  readonly primaryCareClinic = () => this.page.getByRole('combobox', { name: 'Primary care clinic' });
  readonly screeningCountsTab = () => this.page.getByRole('tab', { name: 'Screening counts' });
  readonly screeningCountsPanel = () => this.page.getByRole('tabpanel', { name: 'Screening counts' });
  readonly from = () => this.screeningCountsPanel().getByRole('combobox', { name: 'From' });
  readonly to = () => this.screeningCountsPanel().getByRole('combobox', { name: 'To' });

  async goto() {
    await this.page.goto('home/act-dashboard');
  }
}
