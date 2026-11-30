import { type Page } from '@playwright/test';

export class StudiesPage {
  constructor(readonly page: Page) {}

  readonly studiesTable = () => this.page.getByRole('table', { name: 'Studies' });
  readonly studyRow = (name: string) =>
    this.studiesTable()
      .getByRole('row')
      .filter({ has: this.page.getByRole('cell', { name, exact: true }) });
  readonly createStudyButton = () => this.page.getByRole('button', { name: 'Create study' });
  readonly studyNameInput = () => this.page.getByRole('textbox', { name: 'Study name' });
  readonly saveButton = () => this.page.getByRole('button', { name: 'Save', exact: true });

  async goto() {
    await this.page.goto('home/act-studies');
  }
}
