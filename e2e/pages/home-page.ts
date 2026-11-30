import { type Page } from '@playwright/test';

export class HomePage {
  constructor(readonly page: Page) {}

  readonly leftNav = () => this.page.getByRole('navigation', { name: 'Left navigation' });
  readonly navLink = (name: string) => this.leftNav().getByRole('link', { name, exact: true });
  readonly heading = () => this.page.getByRole('main').getByRole('heading', { level: 1 });

  async goto() {
    await this.page.goto('home');
  }
}
