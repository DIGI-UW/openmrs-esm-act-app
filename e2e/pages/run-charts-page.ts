import { type Page } from '@playwright/test';

export class RunChartsPage {
  constructor(readonly page: Page) {}

  readonly pointsTable = () => this.page.getByRole('main').getByRole('table');
  readonly pointRows = () => this.pointsTable().getByRole('rowgroup').nth(1).getByRole('row');
  readonly error = () => this.page.getByRole('status').filter({ hasText: 'Could not load the run chart' });

  async goto(query: Record<string, string>) {
    await this.page.goto(`home/act-run-charts?${new URLSearchParams(query)}`);
  }
}
