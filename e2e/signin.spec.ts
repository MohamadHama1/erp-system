// Sign-in, sessions and logout in a real browser (SPEC-identity §7, T19): both steps and the 2FA
// code (T20), the account menu, a session ending with a message, the workspace reminder email, a
// session refused in another workspace, and Arabic on a phone. two-factor.spec.ts covers 2FA setup. The server-side rules (AUTH-5, RATE-1, SES-1, SES-2, TEN-1) are
// API-tested in src/server/modules/identity/session.db.test.ts.
import type { Page } from '@playwright/test';
import {
  e2eCode,
  e2eOtherWorkspace,
  e2eOwner,
  e2ePassword,
  e2eWorkspace,
  freshPerson,
} from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';
import { latestEmailTo } from './mailpit.ts';

const html = (page: Page) => page.locator('html');
const home = `/c/${e2eWorkspace.slug}`;
const login = `${home}/login`;

async function signInWithForm(page: Page, email: string, password = e2ePassword): Promise<void> {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** The second step: the code from the authenticator app (T20). */
async function enterCode(page: Page): Promise<void> {
  await page.getByLabel('Code from your authenticator app').fill(e2eCode());
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test.describe('sign-in', () => {
  test('goes through both steps, shows who is signed in, and signs out', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    await page.getByLabel('Workspace address').fill(e2eWorkspace.slug);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(login);
    await expect(
      page.getByRole('heading', { level: 1, name: `Sign in to ${e2eWorkspace.name}` }),
    ).toBeVisible();

    await signInWithForm(page, e2eOwner.email);
    await expect(page.getByLabel('Code from your authenticator app')).toBeFocused();
    await enterCode(page);
    await expect(page).toHaveURL(home);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    await page.getByRole('button', { name: 'Account' }).click();
    const menu = page.getByRole('menu');
    await expect(menu.getByText(e2eOwner.name)).toBeVisible();
    await expect(menu.getByText(e2eOwner.email)).toBeVisible();
    await expect(menu.getByText(`Owner at ${e2eWorkspace.name}`)).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Two-step sign-in' })).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Sign out' }).click();

    await expect(page).toHaveURL(login);
    await expect(page.getByText("You've signed out.")).toBeVisible();
    // The session is gone on the server: the app asks to sign in again, with no "ended" message.
    await page.goto(home);
    await expect(page).toHaveURL(login);
    await expect(page.getByText('Your session ended')).toHaveCount(0);
  });

  test('step 1 takes a pasted link, and says when no workspace has an address', async ({
    page,
    baseURL,
  }) => {
    await page.goto('/login');
    const address = page.getByLabel('Workspace address');
    await address.fill('no-such-company');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('No workspace has this address.', { exact: false })).toBeVisible();
    await expect(address).toHaveAttribute('aria-invalid', 'true');
    await expect(address).toBeFocused();

    await address.fill(`${baseURL ?? ''}${login}`);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(login);
  });

  test('a wrong password and an unknown email get the same message (AUTH-5)', async ({ page }) => {
    await page.goto(login);
    await signInWithForm(page, e2eOwner.email, 'not-the-right-password-1');
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('The email or password is wrong. Check both and try again.');
    await expect(page.getByLabel('Password')).toHaveValue('');
    await expect(page.getByLabel('Password')).toBeFocused();

    await signInWithForm(page, 'nobody@nordvik-lund.example', 'not-the-right-password-1');
    await expect(alert).toHaveText('The email or password is wrong. Check both and try again.');
    await expect(page).toHaveURL(login);
  });

  // Two answers say that it ended: the app's own check, and what the page asked for. Whichever comes
  // last finds the login page open, and mustn't take that for the page to come back to.
  for (const { last, path } of [
    { last: 'the page’s own', path: 'invoices/search' },
    { last: 'the app’s', path: 'session' },
  ]) {
    test(`a session that ends says so, and signing in again returns to the page, when ${last} answer comes last`, async ({
      page,
      baseURL,
    }) => {
      await page.goto(login);
      await signInWithForm(page, e2eOwner.email);
      await enterCode(page);
      await expect(page).toHaveURL(home);
      // A page that asks the server for nothing, so the next click is what finds out.
      await page
        .getByRole('navigation', { name: 'Main navigation' })
        .getByRole('link', {
          name: 'Settings',
        })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

      // The server ends the session behind the page's back, as an idle timeout would.
      const { token } = (await (await page.request.get('/api/csrf-token')).json()) as {
        token: string;
      };
      const ended = await page.request.delete(`/api/c/${e2eWorkspace.slug}/session`, {
        headers: { origin: baseURL ?? '', 'x-csrf-token': token },
      });
      expect(ended.status()).toBe(204);

      const late = `/api/c/${e2eWorkspace.slug}/${path}`;
      let letGo = () => {};
      const held = new Promise<void>((resolve) => (letGo = resolve));
      await page.route(`**${late}`, (route) => held.then(() => route.continue()), { times: 1 });

      await page
        .getByRole('navigation', { name: 'Main navigation' })
        .getByRole('link', {
          name: 'Invoices',
        })
        .click();
      await expect(page).toHaveURL(login);
      await expect(page.getByText('Your session ended. Sign in again to continue.')).toBeVisible();
      const answer = page.waitForResponse((response) => response.url().endsWith(late));
      letGo();
      expect((await answer).status()).toBe(401);

      await signInWithForm(page, e2eOwner.email);
      await enterCode(page);
      await expect(page).toHaveURL(`${home}/invoices`);
      await expect(page.getByRole('heading', { level: 1, name: 'Invoices' })).toBeVisible();
    });
  }

  test("a session for one workspace doesn't open another (TEN-1)", async ({ page, signedIn }) => {
    await signedIn();
    await page.goto(`/c/${e2eOtherWorkspace.slug}`);
    await expect(page).toHaveURL(`/c/${e2eOtherWorkspace.slug}/login`);
    await expect(
      page.getByRole('heading', { level: 1, name: `Sign in to ${e2eOtherWorkspace.name}` }),
    ).toBeVisible();
    // Still signed in where the session belongs.
    await page.goto(home);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });

  test('"Forgot your workspace?" emails a link to the person’s workspace', async ({
    page,
    request,
  }) => {
    const { email } = await freshPerson();
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot your workspace address?' }).click();
    await expect(page).toHaveURL('/login/forgot');
    await page.getByLabel('Your email').fill(email);
    await page.getByRole('button', { name: 'Email me my workspaces' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();

    const text = await latestEmailTo(request, email);
    expect(text).toContain(`http://127.0.0.1:3100/c/${e2eWorkspace.slug}/login`);
    expect(text).not.toContain(e2eOtherWorkspace.slug); // an account has one company (T23a)
  });

  test('an unknown address outside a workspace shows a page, not the app', async ({ page }) => {
    await page.goto('/no-such-page');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to sign-in' }).click();
    await expect(page).toHaveURL('/login');
  });

  test('in Arabic on a phone, sign-in mirrors and the address stays left to right', async ({
    page,
  }) => {
    await withPreferences(page, { language: 'ar' });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(login);
    await expect(html(page)).toHaveAttribute('dir', 'rtl');
    await expect(
      page.getByRole('heading', { level: 1, name: `تسجيل الدخول إلى ${e2eWorkspace.name}` }),
    ).toBeVisible();
    await expect(page.locator('.auth-address bdi')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByLabel('البريد الإلكتروني')).toHaveAttribute('dir', 'ltr');
    const fitsWidth = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fitsWidth, 'no sideways scrolling at 375 px').toBe(true);

    await page.getByLabel('البريد الإلكتروني').fill(e2eOwner.email);
    await page.getByLabel('كلمة المرور').fill(e2ePassword);
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    const code = page.getByLabel('الرمز من تطبيق المصادقة');
    await expect(code).toHaveAttribute('dir', 'ltr');
    await code.fill(e2eCode());
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'لوحة التحكم' })).toBeVisible();
  });
});

test.describe('screenshots for the design review', () => {
  for (const language of ['en', 'ar'] as const) {
    for (const width of [375, 1440]) {
      test(`step 1, step 2 with a notice, and the account menu, ${language}, ${width} px`, async ({
        page,
      }) => {
        const size = `${language}-${width}`;
        await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
        await withPreferences(page, { design: 'soft', theme: 'light', language });
        await page.goto('/login');
        await page.locator('input[name="workspace"]').fill('no-such-company');
        await page.locator('button[type="submit"]').click();
        await expect(page.locator('.field-error')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `test-results/signin/${size}-step1-error.png` });

        await page.goto(login);
        await page.locator('input[name="email"]').fill(e2eOwner.email);
        await page.locator('input[name="password"]').fill(e2ePassword);
        await page.locator('button[type="submit"]').click();
        await page.locator('input[name="code"]').fill(e2eCode());
        await page.locator('button[type="submit"]').click();
        await expect(page).toHaveURL(home);
        await page.locator('.topbar-tools button').last().click();
        await expect(page.getByRole('menu')).toBeVisible();
        await page.waitForTimeout(250); // let the 160 ms opening animation settle
        await page.screenshot({ path: `test-results/signin/${size}-account-menu.png` });
        await page.getByRole('menuitem').last().click();
        await expect(page.locator('.form-notice')).toBeVisible();
        await page.screenshot({ path: `test-results/signin/${size}-signed-out.png` });
      });
    }
  }
});
