// The whole journey, end to end (T24c; app.md §5, website): a visitor on the website creates a
// company, follows the email link, sets up 2FA and reaches the dashboard. The Owner invites an
// Employee, who joins and sets up 2FA too. Then both come back the way people do: the website,
// Log in, the workspace, and the workspace's own sign-in page (SPEC-identity §7), the Owner on a
// desktop and the Employee on a phone. Each step's details and failure paths have their own tests
// (signup, two-factor, members, signin and website specs); this one checks they join up.
//
// The steps run in order, each in a fresh browser, as each person's own device would be: nothing
// carries over from one step to the next except what the server keeps.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { totpCode } from '../tests/setup/totp.ts';
import { expect, test } from './fixtures.ts';
import { latestEmailTo } from './mailpit.ts';

const phone = { width: 390, height: 844 };

/** The key the 2FA setup page shows, as the person would type it into their app. */
async function shownKey(page: Page): Promise<string> {
  return ((await page.locator('.setup-key').textContent()) ?? '').replace(/\s/g, '');
}

/** Turns 2FA on from the setup page, keeps the backup codes, and returns the key. */
async function setUpTwoFactor(page: Page, company: string): Promise<string> {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Set up two-step sign-in' }),
  ).toBeVisible();
  const key = await shownKey(page);
  await page.getByLabel('Code from your authenticator app').fill(totpCode(key));
  await page.getByRole('button', { name: 'Turn on two-step sign-in' }).click();
  await expect(page.locator('.backup-code')).toHaveCount(10);
  await page.getByLabel("I've saved these codes somewhere safe").check();
  await page.getByRole('button', { name: `Continue to ${company}` }).click();
  return key;
}

/** The account menu names the person's role in the company, and signing out ends on its sign-in page. */
async function signOut(page: Page, role: string, company: string, workspace: string) {
  await page.getByRole('button', { name: 'Account' }).click();
  await expect(page.getByRole('menu').getByText(`${role} at ${company}`)).toBeVisible();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`/c/${workspace}/login`);
  await expect(page.getByText("You've signed out.")).toBeVisible();
}

/** From the website's Log in: the workspace step, then the workspace's sign-in page and the code. */
async function logInFromWebsite(
  page: Page,
  person: { email: string; password: string; key: string },
  company: string,
  workspace: string,
): Promise<void> {
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Workspace address').fill(workspace);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(`/c/${workspace}/login`);
  await expect(
    page.getByRole('heading', { level: 1, name: `Sign in to ${company}` }),
  ).toBeVisible();
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password').fill(person.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Code from your authenticator app').fill(totpCode(person.key));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(`/c/${workspace}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
}

test.describe('the journey from the website', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 });

  const id = randomBytes(5).toString('hex');
  const company = 'Fjällbacka Snickeri AB';
  const workspace = `journey-${id}`;
  const owner = { email: `owner-${id}@example.com`, password: 'quiet-harbour-ledger-48', key: '' };
  const employee = {
    email: `employee-${id}@example.com`,
    password: 'amber-meadow-compass-71',
    key: '',
  };
  let invitation = '';

  test('a visitor creates a company from the website, sets up 2FA and invites an Employee', async ({
    page,
  }) => {
    // The website: the hero's action leads to sign-up.
    await page.goto('/');
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: "One place to run a Swedish or German company's week.",
      }),
      // The page can't react while its 3D world starts, which CI draws in software.
    ).toBeVisible({ timeout: 30_000 });
    await page.locator('.block--hero').getByRole('link', { name: 'Create your company' }).click();
    await expect(page).toHaveURL('/signup');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your company' }),
    ).toBeVisible();
    // The server's clock starts when the form gets its token, which also switches the button on.
    await expect(page.getByRole('button', { name: 'Create company' })).toBeEnabled();
    const formOpened = Date.now();

    // Sign-up, and the email's link creates the company.
    await page.getByLabel('Company name').fill(company);
    await page.getByLabel('Workspace address').fill(workspace);
    await expect(page.getByText('Available', { exact: true })).toBeVisible();
    await page.getByLabel('Country').selectOption('SE');
    await page.getByLabel('Your name').fill('Maja Lindqvist');
    await page.getByLabel('Your email').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    // People take a few seconds to fill the form in; anything faster is treated as a bot.
    await page.waitForTimeout(Math.max(0, 3_500 - (Date.now() - formOpened)));
    await page.getByRole('button', { name: 'Create company' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
    const verification = /https?:\/\/[^\s/]+(\/signup\/verify#[A-Za-z0-9_-]{43})/.exec(
      await latestEmailTo(page.request, owner.email),
    )?.[1];
    expect(verification, 'a verification link in the email').toBeDefined();
    await page.goto(verification ?? '');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Your company is ready' }),
    ).toBeVisible();

    // The new Owner sets up 2FA first, then reaches the company's dashboard.
    await page.getByRole('link', { name: 'Set up two-step sign-in' }).click();
    await expect(page).toHaveURL(`/c/${workspace}/two-factor/setup`);
    owner.key = await setUpTwoFactor(page, company);
    await expect(page).toHaveURL(`/c/${workspace}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    // The Owner invites an Employee, then signs out.
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('menuitem', { name: 'Members' }).click();
    await expect(page).toHaveURL(`/c/${workspace}/settings/members`);
    await page.getByLabel('Email', { exact: true }).fill(employee.email);
    await page.getByLabel('Role', { exact: true }).selectOption({ label: 'Employee' });
    await page.getByRole('button', { name: 'Send invitation' }).click();
    await expect(page.getByRole('status')).toContainText(`Invitation sent to ${employee.email}.`);
    invitation =
      /https?:\/\/[^\s/]+(\/invite#[A-Za-z0-9_-]{43})/.exec(
        await latestEmailTo(page.request, employee.email),
      )?.[1] ?? '';
    expect(invitation, 'an invitation link in the email').not.toBe('');
    await signOut(page, 'Owner', company, workspace);
  });

  test('the Employee joins from the email and sets up 2FA', async ({ page }) => {
    await page.goto(invitation);
    await expect(page.getByRole('heading', { level: 1, name: `Join ${company}` })).toBeVisible();
    await expect(
      page.getByText('invited you to join as Employee.', { exact: false }),
    ).toBeVisible();
    await page.getByLabel('Your name').fill('Oskar Nyberg');
    await page.getByLabel('Choose a password').fill(employee.password);
    await page.getByRole('button', { name: `Join ${company}` }).click();
    await expect(page).toHaveURL(`/c/${workspace}/two-factor/setup`);
    employee.key = await setUpTwoFactor(page, company);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await signOut(page, 'Employee', company, workspace);
  });

  test('the Owner comes back from the website on a desktop', async ({ page }) => {
    await page.goto('/');
    await page.locator('.bar').getByRole('link', { name: 'Log in' }).click();
    await logInFromWebsite(page, owner, company, workspace);
    await signOut(page, 'Owner', company, workspace);
  });

  test('the Employee comes back from the website on a phone', async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto('/');
    // On a phone, Log in is in the header's menu.
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.locator('.bar').getByRole('link', { name: 'Log in' }).click();
    await logInFromWebsite(page, employee, company, workspace);
    await signOut(page, 'Employee', company, workspace);
  });
});
