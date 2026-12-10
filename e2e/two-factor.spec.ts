// Two-step sign-in in a real browser (SPEC-identity §8, T20): setup on the first sign-in, with the
// QR code, the key and the backup codes; signing in with a code or a backup code; and new backup
// codes after confirming it's you. The server-side rules (lockout, the step cookie, ADM-2, TEN-1)
// are API-tested in src/server/modules/identity/two-factor.db.test.ts.
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { totpCode } from '../tests/setup/totp.ts';
import { e2eCode, e2ePassword, e2eWorkspace, freshPerson } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';

const home = `/c/${e2eWorkspace.slug}`;
const login = `${home}/login`;
const setup = `${home}/two-factor/setup`;
const backupCodePattern = /^[a-z0-9]{5}-[a-z0-9]{5}$/;

async function signInWithPassword(page: Page, email: string): Promise<void> {
  await page.goto(login);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(e2ePassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** The key the setup page shows, as the person would type it into their app. */
async function shownKey(page: Page): Promise<string> {
  return ((await page.locator('.setup-key').textContent()) ?? '').replace(/\s/g, '');
}

test.describe('two-step sign-in', () => {
  test('the first sign-in sets it up, keeps the backup codes, and a backup code signs in', async ({
    page,
  }) => {
    const person = await freshPerson();
    await signInWithPassword(page, person.email);

    // Nothing else opens before 2FA is on: the app sends the session to setup.
    await expect(page).toHaveURL(setup);
    await page.goto(`${home}/customers`);
    await expect(page).toHaveURL(setup);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Set up two-step sign-in' }),
    ).toBeVisible();
    await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
    const key = await shownKey(page);
    expect(key).toMatch(/^[A-Z2-7]{32}$/);

    const code = page.getByLabel('Code from your authenticator app');
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    await code.fill('12345');
    await page.getByRole('button', { name: 'Turn on two-step sign-in' }).click();
    await expect(page.getByText('Enter the 6-digit code from the app.')).toBeVisible();
    await expect(code).toHaveAttribute('aria-invalid', 'true');

    await code.fill(totpCode(key));
    await page.getByRole('button', { name: 'Turn on two-step sign-in' }).click();
    const saveHeading = page.getByRole('heading', { level: 1, name: 'Save your backup codes' });
    await expect(saveHeading).toBeFocused();
    const codes = await page.locator('.backup-code').allTextContents();
    expect(codes).toHaveLength(10);
    for (const backupCode of codes) expect(backupCode).toMatch(backupCodePattern);

    // The codes download as a text file, one a line.
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download as text' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`erp-system-backup-codes-${e2eWorkspace.slug}.txt`);
    const file = await readFile(await download.path(), 'utf8');
    for (const backupCode of codes) expect(file).toContain(`\n${backupCode}\n`);
    expect(file).toContain(person.email);

    // Continuing needs the tick first.
    const onward = page.getByRole('button', { name: `Continue to ${e2eWorkspace.name}` });
    await onward.click();
    await expect(page.getByText("Tick this once you've saved the codes.")).toBeVisible();
    await page.getByLabel("I've saved these codes somewhere safe").check();
    await onward.click();
    // Back to the page the gate sent them away from.
    await expect(page).toHaveURL(`${home}/customers`);
    await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();

    // Signed out, the next sign-in asks for a code; a backup code works instead, in any case.
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await signInWithPassword(page, person.email);
    await page.getByRole('button', { name: 'Use a backup code instead' }).click();
    const backup = page.getByLabel('Backup code');
    await expect(backup).toBeFocused();
    await backup.fill((codes[0] ?? '').toUpperCase());
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(home);
  });

  test('sign-in asks for the code, and a wrong one says so', async ({ page }) => {
    const email = 'johan.ek@nordvik-lund.example';
    await signInWithPassword(page, email);
    await expect(page).toHaveURL(login);
    await expect(page.locator('.auth-address bdi')).toHaveText(email);
    const code = page.getByLabel('Code from your authenticator app');
    await expect(code).toBeFocused();

    const wrong = e2eCode() === '000000' ? '111111' : '000000';
    await code.fill(wrong);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText("That code didn't work.", { exact: false })).toBeVisible();
    await expect(code).toHaveValue('');
    await expect(code).toBeFocused();

    // Back and forth between the two kinds of code.
    await page.getByRole('button', { name: 'Use a backup code instead' }).click();
    await expect(page.getByLabel('Backup code')).toBeFocused();
    await page.getByRole('button', { name: 'Use the code from the app instead' }).click();

    await code.fill(e2eCode());
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(home);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });

  test('new backup codes need a fresh code first (ADM-2)', async ({ page, signedIn }) => {
    await page.goto(await signedIn('layla.haddad@nordvik-lund.example'));
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('menuitem', { name: 'Two-step sign-in' }).click();
    await expect(page).toHaveURL(`${home}/account/two-factor`);
    await expect(page.getByRole('heading', { level: 1, name: 'Two-step sign-in' })).toBeVisible();

    await page.getByRole('button', { name: 'Get new backup codes' }).click();
    await expect(page.getByRole('heading', { level: 2, name: "Confirm it's you" })).toBeVisible();
    const code = page.getByLabel('Code from your authenticator app');
    await expect(code).toBeFocused();
    await code.fill(e2eCode());
    await page.getByRole('button', { name: 'Confirm' }).click();

    await expect(
      page.getByRole('heading', { level: 2, name: 'Your new backup codes' }),
    ).toBeFocused();
    const codes = await page.locator('.backup-code').allTextContents();
    expect(codes).toHaveLength(10);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.backup-code')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Get new backup codes' })).toBeFocused();

    await page.getByRole('link', { name: `Back to ${e2eWorkspace.name}` }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });

  test('in Arabic on a phone, setup mirrors and the key and code stay left to right', async ({
    page,
  }) => {
    const person = await freshPerson();
    await withPreferences(page, { language: 'ar' });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(login);
    await page.getByLabel('البريد الإلكتروني').fill(person.email);
    await page.getByLabel('كلمة المرور').fill(e2ePassword);
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await expect(page).toHaveURL(setup);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(
      page.getByRole('heading', { level: 1, name: 'إعداد تسجيل الدخول بخطوتين' }),
    ).toBeVisible();
    await expect(page.locator('.setup-key')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByLabel('الرمز من تطبيق المصادقة')).toHaveAttribute('dir', 'ltr');
    const fitsWidth = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fitsWidth, 'no sideways scrolling at 375 px').toBe(true);
  });
});

test.describe('screenshots for the design review', () => {
  for (const language of ['en', 'ar'] as const) {
    for (const width of [375, 1440]) {
      test(`the code step, setup and the backup codes, ${language}, ${width} px`, async ({
        page,
      }) => {
        const size = `${language}-${width}`;
        const person = await freshPerson();
        await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
        await withPreferences(page, { design: 'soft', theme: 'light', language });

        // The code step, after the password.
        await page.goto(login);
        await page.locator('input[name="email"]').fill('johan.ek@nordvik-lund.example');
        await page.locator('input[name="password"]').fill(e2ePassword);
        await page.locator('button[type="submit"]').click();
        await expect(page.locator('input[name="code"]')).toBeFocused();
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `test-results/two-factor/${size}-code-step.png` });

        // Setup, as a new person signs in for the first time.
        await page.context().clearCookies();
        await page.goto(login);
        await page.locator('input[name="email"]').fill(person.email);
        await page.locator('input[name="password"]').fill(e2ePassword);
        await page.locator('button[type="submit"]').click();
        await expect(page).toHaveURL(setup);
        await expect(page.locator('.qr-code')).toBeVisible();
        await page.screenshot({
          path: `test-results/two-factor/${size}-setup.png`,
          fullPage: true,
        });

        await page.locator('input[name="code"]').fill(totpCode(await shownKey(page)));
        await page.locator('form button[type="submit"]').click();
        await expect(page.locator('.backup-code')).toHaveCount(10);
        await page.screenshot({
          path: `test-results/two-factor/${size}-backup-codes.png`,
          fullPage: true,
        });
      });
    }
  }
});
