import { type Page } from '@playwright/test';
import { checkByLabel } from '../commands';

export class UsersPage {
  constructor(readonly page: Page) {}

  readonly usersTable = () => this.page.getByRole('table', { name: 'Users' });
  readonly userRow = (username: string) =>
    this.usersTable()
      .getByRole('row')
      .filter({ has: this.page.getByRole('cell', { name: username, exact: true }) });
  readonly searchUsers = () => this.page.getByRole('searchbox', { name: 'Search users' });
  readonly addUserButton = () => this.page.getByRole('button', { name: 'Add user' });
  readonly roleChoice = (role: string) => this.page.getByRole('checkbox', { name: role, exact: true });
  readonly clinicChoice = (clinic: string) => this.page.getByRole('checkbox', { name: clinic, exact: true });
  readonly saveButton = () => this.page.getByRole('button', { name: 'Save', exact: true });

  async goto() {
    await this.page.goto('home/act-users');
  }

  async fillNewUser(user: { familyName: string; username: string; password: string; role: string; clinic?: string }) {
    await this.page.getByRole('textbox', { name: 'Given name' }).fill('E2E');
    await this.page.getByRole('textbox', { name: 'Family name' }).fill(user.familyName);
    await checkByLabel(this.page.getByRole('radio', { name: 'Female' }));
    await this.page.getByRole('textbox', { name: 'Username' }).fill(user.username);
    await this.page.getByRole('textbox', { name: 'Password', exact: true }).fill(user.password);
    await this.page.getByRole('textbox', { name: 'Confirm password' }).fill(user.password);
    await checkByLabel(this.roleChoice(user.role));
    if (user.clinic) {
      await checkByLabel(this.clinicChoice(user.clinic));
    }
  }
}
