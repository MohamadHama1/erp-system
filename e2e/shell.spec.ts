// T10: the app shell in a real browser, against the production build.
// Navigation, the design / theme / language switches and their persistence, right-to-left, the
// phone drawer, keyboard access, and no horizontal scrolling. Screenshots of every design in both
// themes, in English and Arabic, at 375 and 1440 px go to test-results/shell/ for the design review.
// Since T19 the shell lives under /c/<workspace>/, so each test signs in first.
import { signIn } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';

const designs = ['soft', 'classic', 'violet', 'workspace', 'sky'] as const;
const html = (page: import('@playwright/test').Page) => page.locator('html');

test.describe('desktop, 1440 px', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('navigates between pages from the sidebar', async ({ page, signedIn }) => {
    const home = await signedIn();
    await page.goto(home);
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav.getByRole('link')).toHaveCount(11);
    // The sidebar is the navigation here; the phone menu button stays hidden in every design.
    for (const design of designs) {
      await page.evaluate((d) => {
        document.documentElement.dataset.design = d;
      }, design);
      await expect(page.getByRole('button', { name: 'Open menu' }), design).toBeHidden();
    }
    await expect(nav.getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await nav.getByRole('link', { name: 'Customers' }).click();
    await expect(page).toHaveURL(`${home}/customers`);
    await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Customers' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page).toHaveTitle('Customers · ERP System');
    await nav.getByRole('link', { name: 'Projects' }).click();
    await expect(page.getByText('Coming in a later step')).toBeVisible();
  });

  test('switches design and theme from the header, and remembers them', async ({
    page,
    signedIn,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(await signedIn());
    await expect(html(page)).toHaveAttribute('data-design', 'soft');

    await page.getByRole('button', { name: 'Appearance' }).click();
    await page.getByRole('menuitemradio', { name: 'Classic' }).click();
    await expect(html(page)).toHaveAttribute('data-design', 'classic');

    await page.getByRole('button', { name: 'Appearance' }).click();
    await page.getByRole('menuitemradio', { name: 'Dark' }).click();
    await expect(html(page)).toHaveClass(/\bdark\b/);

    await page.reload();
    await expect(html(page)).toHaveAttribute('data-design', 'classic');
    await expect(html(page)).toHaveClass(/\bdark\b/);
  });

  test('applies saved preferences before the app script runs', async ({ page, browserErrors }) => {
    await withPreferences(page, { design: 'sky', theme: 'dark', language: 'ar' });
    // Block the app bundle: only public/theme-init.js runs.
    await page.route(/\/assets\/index-.*\.js$/, (route) => route.abort());
    await page.goto('/login');
    await expect(html(page)).toHaveAttribute('data-design', 'sky');
    await expect(html(page)).toHaveClass(/\bdark\b/);
    await expect(html(page)).toHaveAttribute('lang', 'ar');
    await expect(html(page)).toHaveAttribute('dir', 'rtl');
    browserErrors.splice(0); // The blocked bundle is reported as a failed load, on purpose.
  });

  test('follows the system theme live when set to System', async ({ page, signedIn }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(await signedIn());
    await expect(html(page)).not.toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html(page)).toHaveClass(/\bdark\b/);
  });

  test('switches to Arabic: translated, right-to-left, and remembered', async ({
    page,
    signedIn,
  }) => {
    await page.goto(await signedIn());
    await page.getByRole('button', { name: 'Language' }).click();
    await page.getByRole('menuitemradio', { name: 'العربية' }).click();

    await expect(html(page)).toHaveAttribute('lang', 'ar');
    await expect(html(page)).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: 'لوحة التحكم' })).toBeVisible();

    // The sidebar now sits on the right.
    const sidebar = await page.locator('.shell-side').boundingBox();
    expect(sidebar?.x ?? 0).toBeGreaterThan(1440 / 2);

    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'لوحة التحكم' })).toBeVisible();
  });

  test('picks the browser language on a first visit', async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      locale: 'de-DE',
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    await page.goto(await signIn(page, baseURL ?? ''));
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
    await context.close();
  });

  test('shows a not-found page inside the shell for unknown addresses', async ({
    page,
    signedIn,
  }) => {
    const home = await signedIn();
    await page.goto(`${home}/no-such-page`);
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to the dashboard' }).click();
    await expect(page).toHaveURL(home);
  });

  test('starts keyboard users with a skip link to the content', async ({ page, signedIn }) => {
    await page.goto(await signedIn());
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); // the app has rendered
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });

  test('reopens the menu at once after a choice', async ({ page, signedIn }) => {
    // Regression (CI, 29 November 2026): reopening while the menu was still animating closed left
    // the new menu unusable. Any closing animation is stretched to a full second here, so the
    // reopen lands inside it on every machine; with no closing animation this passes at once.
    await page.goto(await signedIn());
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.evaluate(() => {
      const sheet = [...document.styleSheets].find((s) => s.href?.includes('/assets/'));
      sheet?.insertRule(
        '.menu-content[data-state="closed"] { animation-duration: 1s !important; }',
        sheet.cssRules.length,
      );
    });
    await page.getByRole('button', { name: 'Appearance' }).click();
    await page.getByRole('menuitemradio', { name: 'Classic' }).click();
    await page.getByRole('button', { name: 'Appearance' }).click();
    await page.getByRole('menuitemradio', { name: 'Dark' }).click({ timeout: 5000 });
    await expect(html(page)).toHaveClass(/\bdark\b/);
    await expect(html(page)).toHaveAttribute('data-design', 'classic');
  });

  test('opens the menus with the keyboard', async ({ page, signedIn }) => {
    await page.goto(await signedIn());
    await page.getByRole('button', { name: 'Appearance' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Appearance' })).toBeFocused();
  });

  test('the Workspace rail keeps every link named', async ({ page, signedIn }) => {
    await withPreferences(page, { design: 'workspace' });
    await page.goto(await signedIn());
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav.getByRole('link', { name: 'Invoices', exact: true })).toBeVisible();
    const rail = await page.locator('.shell-side').boundingBox();
    expect(rail?.width).toBe(72);
  });
});

test.describe('phone, 375 px', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('navigates through the drawer', async ({ page, signedIn }) => {
    const home = await signedIn();
    await page.goto(home);
    await expect(page.locator('.shell-side')).toBeHidden();
    const menuButton = page.getByRole('button', { name: 'Open menu' });

    await menuButton.click();
    const drawer = page.getByRole('dialog', { name: 'Main navigation' });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: 'Invoices' }).click();
    await expect(page).toHaveURL(`${home}/invoices`);
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'Invoices' })).toBeVisible();

    await menuButton.click();
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(menuButton).toBeFocused();
  });
});

for (const language of ['en', 'ar'] as const) {
  for (const width of [360, 1440]) {
    test(`no horizontal scrolling at ${width} px in ${language}, in every design`, async ({
      page,
      signedIn,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await withPreferences(page, { language });
      await page.goto(`${await signedIn()}/projects`);
      await expect(page.locator('.placeholder')).toBeVisible();
      for (const design of designs) {
        await page.evaluate((d) => {
          document.documentElement.dataset.design = d;
        }, design);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${design} overflows by ${overflow} px`).toBeLessThanOrEqual(0);
      }
    });
  }
}

test.describe('screenshots of interactive states for the design review', () => {
  test('the Appearance menu, open', async ({ page, signedIn }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await withPreferences(page, { design: 'soft', theme: 'light' });
    await page.goto(await signedIn());
    await page.getByRole('button', { name: 'Appearance' }).click();
    await expect(page.getByRole('menuitemradio', { name: 'Sky' })).toBeVisible();
    await page.waitForTimeout(250); // let the 160 ms opening animation settle
    await page.screenshot({ path: 'test-results/shell/state-menu-open.png' });
  });

  test('the phone drawer, open, in Arabic', async ({ page, signedIn }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await withPreferences(page, { design: 'sky', theme: 'light', language: 'ar' });
    await page.goto(await signedIn());
    await page.getByRole('button', { name: 'فتح القائمة' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForTimeout(350); // let the 260 ms slide settle
    await page.screenshot({ path: 'test-results/shell/state-drawer-open-ar.png' });
  });
});

test.describe('screenshots for the design review', () => {
  for (const language of ['en', 'ar'] as const) {
    for (const width of [375, 1440]) {
      for (const design of designs) {
        for (const theme of ['light', 'dark'] as const) {
          test(`${design} ${theme}, ${language}, ${width} px`, async ({ page, signedIn }) => {
            await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
            await withPreferences(page, { design, theme, language });
            await page.goto(await signedIn());
            await expect(page.locator('.placeholder')).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            await page.screenshot({
              path: `test-results/shell/${language}-${width}-${design}-${theme}.png`,
            });
          });
        }
      }
    }
  }
});
