import { type Page } from '@playwright/test';
import { type Dayjs } from 'dayjs';

export class ResearchPage {
  constructor(readonly page: Page) {}

  readonly researchAnswer = () =>
    this.page.getByRole('combobox', { name: 'Would the patient like to be considered for research?' });
  readonly addParticipationButton = () => this.page.getByRole('button', { name: 'Add participation' });
  readonly study = () => this.page.getByRole('combobox', { name: 'Study', exact: true });
  readonly studyId = () => this.page.getByRole('textbox', { name: 'Study ID' });
  readonly saveButton = () => this.page.getByRole('button', { name: 'Save', exact: true });

  async fillEnrollmentDate(day: Dayjs) {
    const picker = this.page.getByRole('group', { name: 'Enrollment date' });
    await picker.getByRole('spinbutton', { name: /day/i }).fill(day.format('DD'));
    await picker.getByRole('spinbutton', { name: /month/i }).fill(day.format('MM'));
    await picker.getByRole('spinbutton', { name: /year/i }).fill(day.format('YYYY'));
  }

  async goTo(patientUuid: string) {
    await this.page.goto(`patient/${patientUuid}/chart/act-research`);
  }
}
