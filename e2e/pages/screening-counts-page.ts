import { type Page } from '@playwright/test';

export class ScreeningCountsPage {
  constructor(readonly page: Page) {}

  readonly clinic = () => this.page.getByRole('combobox', { name: 'Clinic' });
  readonly month = () => this.page.getByRole('combobox', { name: 'Month' });
  readonly count = (setting: string, metric: string) =>
    this.page.getByRole('textbox', { name: `${setting}, ${metric}`, exact: true });
  readonly countInputs = () => this.page.getByRole('main').getByRole('textbox');
  readonly settingRow = (setting: string) =>
    this.page.getByRole('row').filter({ has: this.page.getByRole('rowheader', { name: setting, exact: true }) });
  readonly saveButton = () => this.page.getByRole('button', { name: /^Save / });

  async goto() {
    await this.page.goto('home/act-screening-counts');
  }

  async fillSetting(setting: string, values: Record<string, number>) {
    for (const [metric, value] of Object.entries(values)) {
      await this.count(setting, metric).fill(String(value));
    }
  }
}
