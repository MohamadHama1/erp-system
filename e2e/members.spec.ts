// Members and invitations in a real browser (SPEC-identity §9, T21): the Owner invites someone from
// the members page, the email's link opens the invitation, and the new person joins and sets up
// 2FA; someone with an account elsewhere joins with their password and code; and switching an
// account off ends that person's session at once. The server-side rules (who may do what, ADM-2,
// one use per link, TEN-1) are API-tested in src/server/modules/identity/members.db.test.ts.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { totpCode } from '../tests/setup/totp.ts';
import {
  e2eCode,
  e2eOtherWorkspace,
  e2eOwner,
  e2ePassword,
  e2eWorkspace,
  freshPerson,
  signIn,
} from './accounts.ts';
import { expect, test } from './fixtures.ts';
import { latestEmailTo } from './mailpit.ts';

const home = `/c/${e2eWorkspace.slug}`;
const membersPage = `${home}/settings/members`;
const linkPattern = /https?:\/\/[^\s/]+(\/invite#[A-Za-z0-9_-]{43})/;

/** The Owner opens the members page the way a person would: from the account menu. */
async function openMembers(page: Page, signedIn: () => Promise<string>): Promise<void> {
  await page.goto(await signedIn());
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('menuitem', { name: 'Members' }).click();
  await expect(page).toHaveURL(membersPage);
  await expect(page.getByRole('heading', { level: 2, name: 'Members' })).toBeVisible();
}

async function invite(page: Page, email: string, role: 'Manager' | 'Employee'): Promise<string> {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Role', { exact: true }).selectOption({ label: role });
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('status')).toHaveText(
    `Invitation sent to ${email}. The link works once, for 7 days.`,
  );
  await expect(page.getByRole('listitem').filter({ hasText: email })).toContainText(role);
  const text = await latestEmailTo(page.request, email);
  const path = linkPattern.exec(text)?.[1];
  if (path === undefined) throw new Error('no invitation link in the email');
  return path;
}

test.describe('members and invitations', () => {
  test('the Owner invites someone new, who joins, sets up 2FA, and the link then stops working', async ({
    page,
    signedIn,
  }) => {
    await openMembers(page, signedIn);
    const email = `noah.${randomUUID().slice(0, 8)}@nordvik-lund.example`;
    const link = await invite(page, email, 'Manager');

    // The invitee's browser: the token leaves the address bar at once.
    await page.goto(link);
    await expect(page).toHaveURL(/\/invite$/);
    await expect(
      page.getByRole('heading', { level: 1, name: `Join ${e2eWorkspace.name}` }),
    ).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    await expect(page.getByText(`${e2eOwner.name} invited you to join as Manager.`)).toBeVisible();

    // The password policy (AUTH-3) is the server's, shown under the field.
    await page.getByLabel('Your name').fill('Noah Berg');
    await page.getByLabel('Choose a password').fill('too-short');
    await page.getByRole('button', { name: `Join ${e2eWorkspace.name}` }).click();
    await expect(page.getByText('Use at least 12 characters.')).toBeVisible();
    await expect(page.getByLabel('Choose a password')).toBeFocused();

    await page.getByLabel('Choose a password').fill(e2ePassword);
    await page.getByRole('button', { name: `Join ${e2eWorkspace.name}` }).click();
    await expect(page).toHaveURL(`${home}/two-factor/setup`);
    const key = ((await page.locator('.setup-key').textContent()) ?? '').replace(/\s/g, '');
    await page.getByLabel('Code from your authenticator app').fill(totpCode(key));
    await page.getByRole('button', { name: 'Turn on two-step sign-in' }).click();
    await page.getByLabel("I've saved these codes somewhere safe").check();
    await page.getByRole('button', { name: `Continue to ${e2eWorkspace.name}` }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await page.getByRole('button', { name: 'Account' }).click();
    await expect(page.getByText(`Manager at ${e2eWorkspace.name}`)).toBeVisible();
    // Only an Owner manages members.
    await expect(page.getByRole('menuitem', { name: 'Members' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // The link worked once.
    await page.goto(link);
    await expect(
      page.getByRole('heading', { level: 1, name: "This invitation doesn't work" }),
    ).toBeVisible();
  });

  test('someone with an account in another company joins with their password and code', async ({
    page,
    signedIn,
  }) => {
    const person = await freshPerson({ workspace: e2eOtherWorkspace.slug, twoFactor: true });
    await openMembers(page, signedIn);
    const link = await invite(page, person.email, 'Employee');

    await page.goto(link);
    await expect(
      page.getByText('You already have an account with this email.', { exact: false }),
    ).toBeVisible();
    await expect(page.getByLabel('Your name')).toHaveCount(0);
    await page.getByLabel('Password').fill('not-the-password-at-all');
    await page.getByRole('button', { name: `Join ${e2eWorkspace.name}` }).click();
    await expect(page.getByRole('alert')).toHaveText('That password is wrong. Try again.');

    await page.getByLabel('Password').fill(e2ePassword);
    await page.getByRole('button', { name: `Join ${e2eWorkspace.name}` }).click();
    const code = page.getByLabel('Code from your authenticator app');
    await expect(code).toBeFocused();
    await code.fill(e2eCode());
    await page.getByRole('button', { name: `Join ${e2eWorkspace.name}` }).click();

    await expect(page).toHaveURL(home);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await page.getByRole('button', { name: 'Account' }).click();
    await expect(page.getByText(`Employee at ${e2eWorkspace.name}`)).toBeVisible();
  });

  test('switching an account off ends its session, after a fresh code (ADM-2)', async ({
    page,
    signedIn,
    browser,
    baseURL,
  }) => {
    const person = await freshPerson({ twoFactor: true });

    // The person is signed in elsewhere, in a browser of their own.
    const theirs = await browser.newContext({
      baseURL,
      extraHTTPHeaders: { 'x-forwarded-for': '10.254.0.1' },
    });
    const theirPage = await theirs.newPage();
    await theirPage.goto(await signIn(theirPage, baseURL ?? '', person.email));
    await expect(theirPage.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    await openMembers(page, signedIn);
    const row = page.getByRole('listitem').filter({ hasText: person.email });
    await row.getByRole('button', { name: `Actions for ${person.name}` }).click();
    await page.getByRole('menuitem', { name: 'Switch off account' }).click();

    // Switching off needs a code from the last 5 minutes, then goes ahead by itself.
    await expect(page.getByRole('heading', { level: 3, name: "Confirm it's you" })).toBeVisible();
    const code = page.getByLabel('Code from your authenticator app');
    await expect(code).toBeFocused();
    await code.fill(e2eCode());
    await page.getByRole('button', { name: 'Confirm' }).click();
    const notice = page.getByRole('status');
    await expect(notice).toHaveText(
      `${person.name}'s account is switched off. They were signed out everywhere.`,
    );
    await expect(notice).toBeFocused();
    await expect(row).toContainText('Switched off');

    // Their next request finds the session gone, and the app sends them to sign in.
    await theirPage.reload();
    await expect(theirPage).toHaveURL(`${home}/login`);
    await expect(
      theirPage.getByRole('heading', { level: 1, name: `Sign in to ${e2eWorkspace.name}` }),
    ).toBeVisible();

    // Switching on again, within the 5 minutes, needs no new code; focus returns to the menu.
    const actions = row.getByRole('button', { name: `Actions for ${person.name}` });
    await actions.click();
    await page.getByRole('menuitem', { name: 'Switch on account' }).click();
    await expect(notice).toHaveText(
      `${person.name}'s account is switched on again. They can sign in now.`,
    );
    await expect(actions).toBeFocused();
    await expect(row).not.toContainText('Switched off');
    await theirs.close();
  });

  test('the Owner resets a member’s lost 2FA, after a question and a fresh code (T23)', async ({
    page,
    signedIn,
    browser,
    baseURL,
  }) => {
    const person = await freshPerson({ twoFactor: true });
    await openMembers(page, signedIn);
    const row = page.getByRole('listitem').filter({ hasText: person.email });
    const actions = row.getByRole('button', { name: `Actions for ${person.name}` });
    const question = page.getByRole('heading', {
      level: 3,
      name: `Reset two-step sign-in for ${person.name}?`,
    });

    // It asks first, telling the Owner to check who is asking. Cancel goes back to the menu.
    await actions.click();
    await page.getByRole('menuitem', { name: 'Reset two-step sign-in' }).click();
    await expect(question).toBeFocused();
    await expect(page.getByText('in person or by phone', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(question).toHaveCount(0);
    await expect(actions).toBeFocused();

    // Then a code from the last 5 minutes, and it goes ahead by itself.
    await actions.click();
    await page.getByRole('menuitem', { name: 'Reset two-step sign-in' }).click();
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page.getByRole('heading', { level: 3, name: "Confirm it's you" })).toBeVisible();
    await page.getByLabel('Code from your authenticator app').fill(e2eCode());
    await page.getByRole('button', { name: 'Confirm' }).click();
    const notice = page.getByRole('status');
    await expect(notice).toHaveText(
      `Two-step sign-in for ${person.name} was reset. They'll set it up again the next time they sign in, and we emailed them.`,
    );
    await expect(notice).toBeFocused();
    await expect(row).toContainText('Two-step sign-in not set up yet');
    await actions.click();
    await expect(page.getByRole('menuitem', { name: 'Reset two-step sign-in' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    const email = await latestEmailTo(page.request, person.email);
    expect(email).toContain(`${e2eOwner.name} at ${e2eWorkspace.name} reset the two-step sign-in`);

    // Their next sign-in, with the password alone, goes to setting it up again.
    const theirs = await browser.newContext({
      baseURL,
      extraHTTPHeaders: { 'x-forwarded-for': '10.254.0.3' },
    });
    const theirPage = await theirs.newPage();
    await theirPage.goto(`${home}/login`);
    await theirPage.getByLabel('Email', { exact: true }).fill(person.email);
    await theirPage.getByLabel('Password', { exact: true }).fill(e2ePassword);
    await theirPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(theirPage).toHaveURL(`${home}/two-factor/setup`);
    await theirs.close();
  });

  test('a Manager sees that only an Owner manages members', async ({ page, signedIn }) => {
    await signedIn('johan.ek@nordvik-lund.example');
    await page.goto(membersPage);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Only an Owner can manage members' }),
    ).toBeVisible();
    await expect(page.getByLabel('Email', { exact: true })).toHaveCount(0);
  });
});
