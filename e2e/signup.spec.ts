// Company sign-up in a real browser (SPEC-identity §6, T18): the form, the email, the link, the
// company being created, and the new Owner signed in to it (T19), where 2FA setup comes first (T20). The failure paths (reused links, bots, AUTH-5) are API-tested in
// src/server/modules/identity/signup.db.test.ts.
import { randomBytes } from 'node:crypto';
import { expect, test, withPreferences } from './fixtures.ts';
import { latestEmailTo } from './mailpit.ts';

/** Fictional and unique per run: an example.com address and a fresh workspace. */
function newCompany() {
  const id = randomBytes(5).toString('hex');
  return { email: `owner-${id}@example.com`, workspace: `e2e-${id}` };
}

test.describe('company sign-up', () => {
  test('a new company signs up, follows the email link, and is created', async ({
    page,
    request,
  }) => {
    const { email, workspace } = newCompany();
    await page.goto('/signup');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your company' }),
    ).toBeVisible();
    // The server's clock starts when the form gets its token, which also switches the button on.
    await expect(page.getByRole('button', { name: 'Create company' })).toBeEnabled();
    const formOpened = Date.now();

    await page.getByLabel('Company name').fill('Nordvik Lund AB');
    await page.getByLabel('Workspace address').fill(workspace);
    await expect(page.getByText('Available', { exact: true })).toBeVisible();
    await page.getByLabel('Country').selectOption('DE');
    await page.getByLabel('Your name').fill('Anna Berg');
    await page.getByLabel('Your email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('violet-harbour-lantern-92');

    // People take a few seconds to fill the form in; anything faster is treated as a bot (§6).
    await page.waitForTimeout(Math.max(0, 3_500 - (Date.now() - formOpened)));
    await page.getByRole('button', { name: 'Create company' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();

    const text = await latestEmailTo(request, email);
    expect(text).toContain('Nordvik Lund AB');
    const link = /http:\/\/127\.0\.0\.1:3100\/signup\/verify#[A-Za-z0-9_-]{43}/.exec(text)?.[0];
    expect(link, 'a verification link in the email').toBeDefined();

    await page.goto(link ?? '');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Your company is ready' }),
    ).toBeVisible();
    // The page names the company as it was typed, and gives its address.
    await expect(
      page.getByText(`Nordvik Lund AB has been created`, { exact: false }),
    ).toBeVisible();
    await expect(page.getByText(`/c/${workspace}`)).toBeVisible();
    // The token never stays in the address bar or the history.
    expect(page.url()).toBe('http://127.0.0.1:3100/signup/verify');

    // The link signed the new Owner in, and two-step sign-in comes before anything else (T20).
    await page.getByRole('link', { name: 'Set up two-step sign-in' }).click();
    await expect(page).toHaveURL(`/c/${workspace}/two-factor/setup`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Set up two-step sign-in' }),
    ).toBeVisible();
    await expect(page.getByText('To keep Nordvik Lund AB safe', { exact: false })).toBeVisible();
    await page.goto(`/c/${workspace}`);
    await expect(page).toHaveURL(`/c/${workspace}/two-factor/setup`);
  });

  test('in Arabic on a phone, the form mirrors and the address stays left to right', async ({
    page,
  }) => {
    await withPreferences(page, { language: 'ar' });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/signup');
    await expect(page.getByRole('heading', { level: 1, name: 'أنشئ شركتك' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('.input-group')).toHaveAttribute('dir', 'ltr');

    const fitsWidth = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fitsWidth, 'no sideways scrolling at 375 px').toBe(true);

    await page.getByLabel('عنوان مساحة العمل').fill('admin');
    await expect(page.getByText('هذا العنوان محجوز')).toBeVisible(); // reserved
  });
});
