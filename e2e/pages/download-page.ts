import { type Download, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const linesOf = async (download: Download) =>
  (await readFile(await download.path(), 'utf8')).split(/\r?\n/).filter(Boolean);

export class DownloadPage {
  constructor(readonly page: Page) {}

  readonly form = (name: string) => this.page.getByRole('checkbox', { name, exact: true });
  readonly primaryCareClinic = () => this.page.getByRole('combobox', { name: 'Primary care clinic' });
  readonly patientField = (name: string) => this.page.getByRole('checkbox', { name, exact: true });
  readonly downloadButton = () => this.page.getByRole('button', { name: 'Download CSV' });

  async goto() {
    await this.page.goto('home/act-download');
  }

  async download(): Promise<{ filename: string; lines: Array<string> }> {
    const [download] = await Promise.all([this.page.waitForEvent('download'), this.downloadButton().click()]);
    return { filename: download.suggestedFilename(), lines: await linesOf(download) };
  }

  /** Downloads the CSV and returns its lines, or none when the page says no saved form matches. */
  async downloadLines(): Promise<Array<string>> {
    const outcome = Promise.race([
      this.page.waitForEvent('download').then(linesOf),
      this.page
        .getByText('No saved forms match')
        .waitFor()
        .then(() => [] as Array<string>),
    ]);
    await this.downloadButton().click();
    return outcome;
  }
}
