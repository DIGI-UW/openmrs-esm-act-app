import { expect } from '@playwright/test';
import { type ActRole } from '../commands';
import { roleStorageState, test } from '../core';
import { HomePage } from '../pages';

const allLinks = [
  'Registry',
  'Worklists',
  'Dashboard',
  'Users and roles',
  'Logs',
  'Studies',
  'Screening counts',
  'Download data',
  'Flags and adherence',
];

const roles: Array<{ role: ActRole; home: string; links: Array<string> }> = [
  {
    role: 'cc',
    home: 'ACT home',
    links: ['Registry', 'Worklists', 'Dashboard', 'Studies', 'Screening counts', 'Download data'],
  },
  { role: 'dc', home: 'Home', links: [] },
  {
    role: 'cl',
    home: 'ACT home',
    links: ['Registry', 'Worklists', 'Dashboard', 'Studies', 'Screening counts', 'Download data'],
  },
  {
    role: 'sa',
    home: 'ACT home',
    links: [
      'Registry',
      'Worklists',
      'Dashboard',
      'Users and roles',
      'Logs',
      'Studies',
      'Screening counts',
      'Download data',
    ],
  },
  {
    role: 'ia',
    home: 'Home',
    links: [
      'Dashboard',
      'Users and roles',
      'Logs',
      'Studies',
      'Screening counts',
      'Flags and adherence',
      'Download data',
    ],
  },
  {
    role: 'ga',
    home: 'ACT home',
    links: [
      'Registry',
      'Worklists',
      'Dashboard',
      'Users and roles',
      'Logs',
      'Studies',
      'Screening counts',
      'Download data',
    ],
  },
];

for (const { role, home, links } of roles) {
  test.describe(`As ${role}`, () => {
    test.use({ storageState: roleStorageState(role) });

    test(`The ${role} account lands on ${home} and sees only its role's links`, async ({ page }) => {
      const homePage = new HomePage(page);

      await test.step('When I open the home page', async () => {
        await homePage.goto();
      });

      await test.step(`Then I land on ${home}`, async () => {
        await expect(homePage.heading()).toHaveText(home);
      });

      await test.step("And the left menu has my role's links and no others", async () => {
        for (const link of links) {
          await expect(homePage.navLink(link)).toBeVisible();
        }
        for (const link of allLinks.filter((name) => !links.includes(name))) {
          await expect(homePage.navLink(link)).toBeHidden();
        }
      });
    });
  });
}
