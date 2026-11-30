import { randomBytes } from 'node:crypto';
import { type Page, expect } from '@playwright/test';
import {
  actRoles,
  e2eCardiacClinic,
  e2eOtherClinicUser,
  e2ePrimaryCareClinic,
  e2eUsers,
  removeUser,
} from '../commands';
import { roleStorageState, test } from '../core';
import { UsersPage } from '../pages';

// The report records what is typed, so the new user gets a password of its own rather than the role accounts'.
const newUserPassword = `E2e${randomBytes(9).toString('hex')}A1`;
const newUsername = () => `e2e-new-${Date.now().toString(36)}${test.info().workerIndex}`;

/** Changes the new user the page sends, as a user could by editing the request, to reach ACT Core's own checks. */
async function alterCreatedUser(page: Page, change: (body: Record<string, unknown>) => Record<string, unknown>) {
  await page.route(/\/ws\/rest\/v1\/user$/, (route) =>
    route.request().method() === 'POST'
      ? route.continue({ postData: JSON.stringify(change(route.request().postDataJSON())) })
      : route.continue(),
  );
}

test.describe('As sa', () => {
  test.use({ storageState: roleStorageState('sa') });

  let created: Array<string> = [];

  test.afterEach(async ({ api }) => {
    for (const username of created) {
      await removeUser(api, username);
    }
    created = [];
  });

  test('A clinic-limited site administrator sees only the users of their clinics', async ({ page }) => {
    const usersPage = new UsersPage(page);

    await test.step('When I open Users and roles', async () => {
      await usersPage.goto();
    });

    await test.step('Then I am told I manage the users of my clinics', async () => {
      await expect(page.getByText('The users of your clinics')).toBeVisible();
    });

    await test.step("And I see my clinic's users but not a user at another clinic", async () => {
      for (const role of ['cc', 'dc', 'cl'] as const) {
        await expect(usersPage.userRow(e2eUsers[role].username)).toContainText(e2ePrimaryCareClinic.name);
      }
      await usersPage.searchUsers().fill('e2e-cl');
      await expect(usersPage.userRow(e2eUsers.cl.username)).toBeVisible();
      await expect(usersPage.userRow(e2eOtherClinicUser.username)).toHaveCount(0);
    });

    await test.step("And I can edit my clinic's clinician but not my own account", async () => {
      await expect(usersPage.userRow(e2eUsers.cl.username).getByRole('button', { name: 'Edit user' })).toBeVisible();
      await usersPage.searchUsers().fill(e2eUsers.sa.username);
      await expect(usersPage.userRow(e2eUsers.sa.username)).toBeVisible();
      await expect(usersPage.userRow(e2eUsers.sa.username).getByRole('button', { name: 'Edit user' })).toHaveCount(0);
    });
  });

  test('A clinic-limited site administrator adds a clinician at their clinic', async ({ page }) => {
    const usersPage = new UsersPage(page);
    const username = newUsername();
    created.push(username);

    await test.step('When I add a user, I am offered only the clinician roles and my own clinic', async () => {
      await usersPage.goto();
      await usersPage.addUserButton().click();
      await expect(usersPage.roleChoice('Clinician')).toBeVisible();
      await expect(usersPage.roleChoice('Site Administrator')).toHaveCount(0);
      await expect(usersPage.clinicChoice(e2ePrimaryCareClinic.name)).toBeVisible();
      await expect(usersPage.clinicChoice(e2eCardiacClinic.name)).toHaveCount(0);
    });

    await test.step('And I save a clinician at my clinic', async () => {
      await usersPage.fillNewUser({
        familyName: 'Added',
        username,
        password: newUserPassword,
        role: 'Clinician',
        clinic: e2ePrimaryCareClinic.name,
      });
      await usersPage.saveButton().click();
    });

    await test.step('Then the user is saved and listed at my clinic', async () => {
      await expect(page.getByText('User saved', { exact: true })).toBeVisible();
      await usersPage.searchUsers().fill(username);
      await expect(usersPage.userRow(username)).toContainText('Clinician');
      await expect(usersPage.userRow(username)).toContainText(e2ePrimaryCareClinic.name);
    });
  });

  test('ACT Core refuses a new user at a clinic that is not the site administrator’s', async ({ page }) => {
    const usersPage = new UsersPage(page);
    const username = newUsername();
    created.push(username);

    await test.step('Given the new user is sent with another clinic instead of mine', async () => {
      await alterCreatedUser(page, (body) => ({
        ...body,
        userProperties: { 'actcore.clinics': e2eCardiacClinic.uuid },
      }));
    });

    await test.step('When I add a clinician', async () => {
      await usersPage.goto();
      await usersPage.addUserButton().click();
      await usersPage.fillNewUser({
        familyName: 'Refused',
        username,
        password: newUserPassword,
        role: 'Clinician',
        clinic: e2ePrimaryCareClinic.name,
      });
      await usersPage.saveButton().click();
    });

    await test.step("Then the user is not saved, and ACT Core's reason is shown", async () => {
      await expect(page.getByText('Could not save the user')).toBeVisible();
      await expect(page.getByText(/You can give or take away only your own clinics/)).toBeVisible();
      await expect(page.getByText('User saved', { exact: true })).toBeHidden();
    });
  });

  test('ACT Core refuses a role beyond the clinician roles from a site administrator', async ({ page }) => {
    const usersPage = new UsersPage(page);
    const username = newUsername();
    created.push(username);

    await test.step('Given the new user is sent with the Site Administrator role', async () => {
      await alterCreatedUser(page, (body) => ({ ...body, roles: [actRoles.sa.uuid] }));
    });

    await test.step('When I add a clinician', async () => {
      await usersPage.goto();
      await usersPage.addUserButton().click();
      await usersPage.fillNewUser({
        familyName: 'Refused',
        username,
        password: newUserPassword,
        role: 'Clinician',
        clinic: e2ePrimaryCareClinic.name,
      });
      await usersPage.saveButton().click();
    });

    await test.step("Then the user is not saved, and ACT Core's reason is shown", async () => {
      await expect(page.getByText('Could not save the user')).toBeVisible();
      await expect(page.getByText(/You can give a user only the clinician roles/)).toBeVisible();
    });
  });
});

for (const role of ['ia', 'ga'] as const) {
  test.describe(`As ${role}`, () => {
    test.use({ storageState: roleStorageState(role) });

    test(`The ${role} account sees users at every clinic and can give the Site Administrator role`, async ({
      page,
    }) => {
      const usersPage = new UsersPage(page);

      await test.step('When I open Users and roles', async () => {
        await usersPage.goto();
      });

      await test.step('Then I see users of any clinic, with no clinic notice', async () => {
        await usersPage.searchUsers().fill(e2eOtherClinicUser.username);
        await expect(usersPage.userRow(e2eOtherClinicUser.username)).toContainText(e2eCardiacClinic.name);
        await expect(page.getByText('The users of your clinics')).toHaveCount(0);
      });

      await test.step('And a new user can be given the Site Administrator role and any clinic', async () => {
        await usersPage.addUserButton().click();
        await expect(usersPage.roleChoice('Site Administrator')).toBeVisible();
        await expect(usersPage.clinicChoice(e2eCardiacClinic.name)).toBeVisible();
        await expect(usersPage.clinicChoice(e2ePrimaryCareClinic.name)).toBeVisible();
      });
    });
  });
}
