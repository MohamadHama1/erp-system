// INP-2 (security pass 1, 2026-12-11): script text typed into every free-text field the app has
// so far shows as plain text on every page that shows it, and never runs. The fields are the
// company name and the Owner's name at sign-up, and a new member's name when they join. Emails
// can't hold these: they must be valid addresses. The fixtures fail the test on any page error,
// console error or CSP violation; here a dialog, an injected element or a script fails it too.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { totpCode } from '../tests/setup/totp.ts';
import { e2ePassword } from './accounts.ts';
import { expect, test } from './fixtures.ts';
import { latestEmailTo } from './mailpit.ts';

const id = randomBytes(4).toString('hex');
const companyName = `<script>alert(1)</script> ${id}`;
const ownerName = `<img src=x onerror=alert(1)> Berg`;
const memberName = `<script>alert(2)</script> Noah`;
const workspace = `e2e-xss-${id}`;
const home = `/c/${workspace}`;

/** Dialogs and page errors, from any page this test opens. */
const problems: string[] = [];

function watch(page: Page): void {
  page.on('dialog', (dialog) => {
    problems.push(`dialog: ${dialog.message()}`);
    void dialog.dismiss();
  });
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
}

/** Nothing the payloads could have made: no image pointing at "x", no script mentioning alert. */
async function expectNothingInjected(page: Page): Promise<void> {
  const injected = await page.evaluate(() => ({
    images: document.querySelectorAll('img[src="x"], [onerror]').length,
    scripts: [...document.scripts].filter((script) => script.textContent.includes('alert(')).length,
  }));
  expect(injected).toEqual({ images: 0, scripts: 0 });
}

/** The 2FA setup the sign-up and the invitation both lead to; returns the key it showed. */
async function setUpTwoFactor(page: Page): Promise<string> {
  await expect(page).toHaveURL(`${home}/two-factor/setup`);
  await expect(page.getByText(`To keep ${companyName} safe`, { exact: false })).toBeVisible();
  const key = ((await page.locator('.setup-key').textContent()) ?? '').replace(/\s/g, '');
  await page.getByLabel('Code from your authenticator app').fill(totpCode(key));
  await page.getByRole('button', { name: 'Turn on two-step sign-in' }).click();
  await page.getByLabel("I've saved these codes somewhere safe").check();
  await page.getByRole('button', { name: `Continue to ${companyName}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  return key;
}

test('script text in every text field shows as plain text, and never runs (INP-2)', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  watch(page);

  // Sign-up: the company name and the Owner's name.
  const email = `owner-${id}@example.com`;
  await page.goto('/signup');
  const formOpened = Date.now();
  await page.getByLabel('Company name').fill(companyName);
  await page.getByLabel('Workspace address').fill(workspace);
  await expect(page.getByText('Available', { exact: true })).toBeVisible();
  await page.getByLabel('Your name').fill(ownerName);
  await page.getByLabel('Your email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(e2ePassword);
  await page.waitForTimeout(Math.max(0, 3_500 - (Date.now() - formOpened)));
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();

  // The email is plain text, so it carries the name exactly as typed.
  const text = await latestEmailTo(request, email);
  expect(text).toContain(companyName);
  const link = /http:\/\/127\.0\.0\.1:3100\/signup\/verify#[A-Za-z0-9_-]{43}/.exec(text)?.[0];
  await page.goto(link ?? '');
  await expect(page.getByText(`${companyName} has been created`, { exact: false })).toBeVisible();
  await expectNothingInjected(page);

  await page.getByRole('link', { name: 'Set up two-step sign-in' }).click();
  await setUpTwoFactor(page);
  await expectNothingInjected(page);

  await page.getByRole('button', { name: 'Account' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByText(ownerName, { exact: true })).toBeVisible();
  await expect(menu.getByText(`Owner at ${companyName}`)).toBeVisible();
  await expectNothingInjected(page);

  // An invitation, accepted in another browser: the new member's name.
  await menu.getByRole('menuitem', { name: 'Members' }).click();
  await expect(page).toHaveURL(`${home}/settings/members`);
  const memberEmail = `noah-${id}@example.com`;
  await page.getByLabel('Email', { exact: true }).fill(memberEmail);
  await page.getByLabel('Role', { exact: true }).selectOption({ label: 'Employee' });
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('status')).toContainText(memberEmail);
  const invitation = await latestEmailTo(request, memberEmail);
  expect(invitation).toContain(ownerName);
  const invitePath = /https?:\/\/[^\s/]+(\/invite#[A-Za-z0-9_-]{43})/.exec(invitation)?.[1];

  const theirs = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { 'x-forwarded-for': `10.253.${id.charCodeAt(0)}.${id.charCodeAt(1)}` },
  });
  try {
    const theirPage = await theirs.newPage();
    watch(theirPage);
    await theirPage.goto(invitePath ?? '');
    await expect(
      theirPage.getByRole('heading', { level: 1, name: `Join ${companyName}` }),
    ).toBeVisible();
    await expect(
      theirPage.getByText(`${ownerName} invited you to join as Employee.`),
    ).toBeVisible();
    await expectNothingInjected(theirPage);
    await theirPage.getByLabel('Your name').fill(memberName);
    await theirPage.getByLabel('Choose a password').fill(e2ePassword);
    await theirPage.getByRole('button', { name: `Join ${companyName}` }).click();
    await setUpTwoFactor(theirPage);
    await theirPage.getByRole('button', { name: 'Account' }).click();
    await expect(theirPage.getByRole('menu').getByText(memberName, { exact: true })).toBeVisible();
    await expectNothingInjected(theirPage);
  } finally {
    await theirs.close();
  }

  // The Owner's pages that list people: members, and the security log.
  await page.reload();
  const people = page.getByRole('region', { name: /^People/ });
  await expect(people.getByText(memberName, { exact: true })).toBeVisible();
  await expect(people.getByText(ownerName, { exact: true })).toBeVisible();
  await expectNothingInjected(page);

  // The bell, which tells the Owner the new member joined (T26).
  await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  await expect(
    page.getByRole('menuitem').getByText(`${memberName} joined as Employee`, { exact: true }),
  ).toBeVisible();
  await expectNothingInjected(page);
  await page.keyboard.press('Escape');

  await page.goto(`${home}/settings/security-log`);
  await expect(page.getByRole('heading', { level: 2, name: 'Security log' })).toBeVisible();
  const events = page.getByRole('region', { name: 'Events' });
  await expect(events.getByText(memberName, { exact: false }).first()).toBeVisible();
  await expect(page.getByLabel('Person').locator('option', { hasText: ownerName })).toHaveCount(1);
  await expectNothingInjected(page);

  // The workspace's sign-in page names the company.
  await page.context().clearCookies();
  await page.goto(`${home}/login`);
  await expect(page.getByText(companyName, { exact: false }).first()).toBeVisible();
  await expectNothingInjected(page);

  expect(problems).toEqual([]);
});
