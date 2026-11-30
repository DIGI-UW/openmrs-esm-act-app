import { type Page } from '@playwright/test';

export class LogsPage {
  constructor(readonly page: Page) {}

  readonly tab = (name: RegExp) => this.page.getByRole('tab', { name });
  readonly panel = () => this.page.getByRole('tabpanel');
  readonly userFilter = () => this.panel().getByRole('textbox', { name: 'User' });
  readonly patientFilter = () => this.panel().getByRole('textbox', { name: 'Patient' });
  readonly actionFilter = () => this.panel().getByRole('combobox', { name: 'Action' });
  readonly formFilter = () => this.panel().getByRole('combobox', { name: 'Form' });
  readonly rows = () => this.panel().getByRole('table').getByRole('rowgroup').nth(1).getByRole('row');
  readonly noEntries = () => this.panel().getByText('No entries match');

  async goto() {
    await this.page.goto('home/act-logs');
  }
}
