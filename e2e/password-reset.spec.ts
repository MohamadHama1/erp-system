// Password reset in a real browser (SPEC-identity §9, T22): "Forgot your password?" on the sign-in
// page, the email's link, the new password, every open session ending, and signing in again with
// the new password and the code. A used link then says so. The server-side rules (AUTH-5's single
// answer, AUTH-6's lifetime and single use, the rate limits) are API-tested in
// src/server/modules/identity/password-reset.db.test.ts.
import { e2eCode, e2ePassword, e2eWorkspace, freshPerson, signIn } from './accounts.ts';
import { expect, test } from './fixtures.ts';
import { latestEmailTo } from './mailpit.ts';

const home = `/c/${e2eWorkspace.slug}`;
const linkPattern = /https?:\/\/[^\s/]+(\/password-reset#[A-Za-z0-9_-]{43})/;
// The new password: another test value, made from the shared one.
const newPassword = `${e2ePassword}-reset`;

test('someone resets a forgotten password, every session ends, and they sign in with the new one', async ({
  page,
  browser,
  baseURL,
}) => {
  const person = await freshPerson({ twoFactor: true });

  // The person is still signed in elsewhere, in a browser of their own.
  const theirs = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { 'x-forwarded-for': '10.254.0.2' },
  });
  const theirPage = await theirs.newPage();
  await theirPage.goto(await signIn(theirPage, baseURL ?? '', person.email));
  await expect(theirPage.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

  // "Forgot your password?" on the workspace's sign-in page.
  await page.goto(`${home}/login`);
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(page).toHaveURL('/login/reset');
  await expect(page.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeVisible();
  await page.getByLabel('Your email').fill(person.email);
  await page.getByRole('button', { name: 'Email me a link' }).click();
  await expect(page.getByRole('status')).toHaveText(
    `If ${person.email} has an account, we've sent a link there. It works for 30 minutes, and can take a minute to arrive.`,
  );
  await expect(page.getByRole('link', { name: 'Back to sign-in' })).toHaveAttribute(
    'href',
    `${home}/login`,
  );

  // The email's link: the token leaves the address bar at once.
  const link = linkPattern.exec(await latestEmailTo(page.request, person.email))?.[1];
  if (link === undefined) throw new Error('no reset link in the email');
  await page.goto(link);
  await expect(page).toHaveURL(/\/password-reset$/);
  const heading = page.getByRole('heading', { level: 1, name: 'Choose a new password' });
  await expect(heading).toBeFocused();
  await expect(page.getByText(person.email)).toBeVisible();

  // The password policy (AUTH-3) is the server's, shown under the field.
  const field = page.getByLabel('New password', { exact: true });
  await field.fill('too-short');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Use at least 12 characters.')).toBeVisible();
  await expect(field).toBeFocused();

  await field.fill(newPassword);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Your password is changed' }),
  ).toBeFocused();
  expect(await latestEmailTo(page.request, person.email)).toContain('was just changed');

  // Their other browser's session has ended.
  await theirPage.reload();
  await expect(theirPage).toHaveURL(`${home}/login`);
  await theirs.close();

  // Signing in again takes the new password, and still the code.
  await page.getByRole('link', { name: `Sign in to ${e2eWorkspace.name}` }).click();
  await expect(page).toHaveURL(`${home}/login`);
  await page.getByLabel('Email', { exact: true }).fill(person.email);
  await page.getByLabel('Password', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const code = page.getByLabel('Code from your authenticator app');
  await expect(code).toBeFocused();
  await code.fill(e2eCode());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(home);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

  // The link worked once: opened again, it says so and offers a new one.
  await page.goto(link);
  await expect(
    page.getByRole('heading', { level: 1, name: "This link doesn't work" }),
  ).toBeFocused();
  await page.getByRole('link', { name: 'Ask for a new link' }).click();
  await expect(page).toHaveURL('/login/reset');
});
