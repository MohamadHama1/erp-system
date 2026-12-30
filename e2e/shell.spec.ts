// T10: the app shell in a real browser, against the production build.
// Navigation, the design / theme / language switches and their persistence, right-to-left, the
// phone drawer, keyboard access, and no horizontal scrolling. Screenshots of every design in both
// themes, in English and Arabic, at 375 and 1440 px go to test-results/shell/ for the design review.
// Since T19 the shell lives under /c/<workspace>/, so each test signs in first.
import type { Page } from '@playwright/test';
import { signIn } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';

const designs = ['soft', 'classic', 'violet', 'workspace', 'sky'] as const;
const html = (page: Page) => page.locator('html');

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
    await nav.getByRole('link', { name: 'Reports' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Reports' })).toBeVisible();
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
    await page.route(/\/assets\/app-.*\.js$/, (route) => route.abort());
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

  // The menus' code comes after the page (SPEC-platform §8.7), so someone can be faster than it.
  test.describe('a menu that is asked for before its code is there', () => {
    /** Holds the menus' code back until `arrive` is called. */
    async function holdMenus(page: Page) {
      let arrive = () => {};
      const arrived = new Promise<void>((resolve) => (arrive = resolve));
      await page.route(/\/assets\/dropdown-menu-.*\.js$/, async (route) => {
        await arrived;
        await route.continue();
      });
      return () => arrive();
    }

    test('opens when it arrives, once clicked', async ({ page, signedIn }) => {
      const arrive = await holdMenus(page);
      await page.goto(await signedIn());
      const account = page.getByRole('button', { name: 'Account' });
      await expect(account).toHaveAttribute('aria-haspopup', 'menu');
      await expect(account).toHaveAttribute('aria-expanded', 'false');
      await account.click();
      await expect(page.getByRole('menu')).toHaveCount(0);
      arrive();
      await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(account).toBeFocused();
    });

    test('opens with the keyboard too, and loads the notifications', async ({ page, signedIn }) => {
      const arrive = await holdMenus(page);
      await page.goto(await signedIn());
      await page.getByRole('button', { name: /^Notifications/ }).focus();
      await page.keyboard.press('ArrowDown');
      arrive();
      await expect(page.getByRole('menu')).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Mark all as read' })).toBeVisible();
      await expect(page.getByRole('menu')).not.toContainText('Loading');
    });

    // The code arrives in one turn of the browser and React draws the menu's own button in the next.
    // In between the first button is still there, and a press on it was lost (T53). React asks for
    // that next turn with a message to itself, so the press comes right when it does.
    test('opens when it is pressed just as its code arrives', async ({ page, signedIn }) => {
      const arrive = await holdMenus(page);
      // The other menus stay away, so that the message is about this one.
      await page.route(/\/assets\/(Appearance|Language|Account)\w+-.*\.js$/, () => undefined);
      await page.goto(await signedIn());
      const bell = page.getByRole('button', { name: /^Notifications/ });
      await bell.hover(); // asks for the code, not for the menu
      await expect(page.locator('link[href*="/NotificationMenu-"]')).toHaveCount(1);
      await bell.evaluate(
        (button) =>
          new Promise<void>((armed) => {
            const press = () => {
              const first = button.isConnected && !button.hasAttribute('data-state');
              document.documentElement.dataset['pressed'] = first ? 'in between' : 'late';
              button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
            };
            const ports = MessagePort.prototype as { postMessage: (message: unknown) => void };
            const { postMessage } = ports;
            let atRest = false;
            const rest = () =>
              setTimeout(() => {
                atRest = true;
                armed();
              }, 500);
            let timer = rest();
            ports.postMessage = function (message) {
              if (atRest) {
                ports.postMessage = postMessage;
                queueMicrotask(press);
              } else {
                clearTimeout(timer); // the page is still drawing its own content
                timer = rest();
              }
              postMessage.call(this, message);
            };
          }),
      );
      arrive();
      await expect(page.locator('html')).toHaveAttribute('data-pressed', 'in between');
      await expect(page.getByRole('menuitem', { name: 'Mark all as read' })).toBeVisible();
    });

    test('leaves the focus where it is when it was only reached', async ({ page, signedIn }) => {
      const arrive = await holdMenus(page);
      await page.goto(await signedIn());
      const language = page.getByRole('button', { name: 'Language' });
      await language.focus();
      arrive();
      await expect(language).toHaveAttribute('data-state', 'closed'); // the menu's own button now
      await expect(language).toBeFocused();
      await expect(page.getByRole('menu')).toHaveCount(0);
    });

    test('the page works without it, when its code never comes', async ({
      page,
      signedIn,
      browserErrors,
    }) => {
      let refuse = true;
      await page.route(/\/assets\/dropdown-menu-.*\.js$/, (route) =>
        refuse ? route.abort() : route.continue(),
      );
      await page.goto(await signedIn());
      const appearance = page.getByRole('button', { name: 'Appearance' });
      const refused = page.waitForEvent('requestfailed');
      await appearance.click();
      await refused;
      await page.getByRole('link', { name: 'Tasks', exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
      refuse = false;
      await page.reload(); // back online
      await appearance.click();
      await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toBeVisible();
      browserErrors.splice(0); // The refused file is reported as a failed load, on purpose.
    });
  });

  test('asks who is signed in and what the dashboard shows before the app is there, and only once', async ({
    page,
    signedIn,
  }) => {
    const home = await signedIn();
    const asked: string[] = [];
    page.on('request', (request) => asked.push(new URL(request.url()).pathname));
    let arrive = () => {};
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    await page.route(/\/assets\/app-.*\.js$/, async (route) => {
      await arrived;
      await route.continue();
    });
    const answers = [/\/session$/, /\/dashboard$/].map((path) => page.waitForResponse(path));
    const opened = page.goto(home);
    await Promise.all(answers); // while the app's own code is still being held back
    arrive();
    await opened;
    await expect(page.getByRole('region', { name: 'My tasks' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(asked.filter((path) => path.endsWith('/session'))).toHaveLength(1);
    expect(asked.filter((path) => path.endsWith('/dashboard'))).toHaveLength(1);
    // Only the texts of the language in use.
    expect(asked.filter((path) => /\/assets\/(en|sv|de|ar)-/.test(path))).toHaveLength(1);
  });

  test('asks only once for someone who is not signed in either', async ({
    page,
    signedIn,
    browserErrors,
  }) => {
    const home = await signedIn();
    await page.context().clearCookies();
    const asked: string[] = [];
    page.on('request', (request) => asked.push(new URL(request.url()).pathname));
    await page.goto(`${home}/tasks`);
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(asked.filter((path) => path.endsWith('/session'))).toHaveLength(1);
    browserErrors.splice(0); // The refused session is reported as a failed load, on purpose.
  });

  test("starts loading the page's code before it knows who is signed in", async ({
    page,
    signedIn,
  }) => {
    const home = await signedIn();
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    await page.route(/\/session$/, async (route) => {
      await answered;
      await route.continue();
    });
    const code = page.waitForRequest(/\/assets\/TasksPage-.*\.js$/);
    await page.goto(`${home}/tasks`);
    await code; // while the session is still being held back
    answer();
    await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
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
      await page.goto(`${await signedIn()}/settings`);
      await expect(page.locator('.settings-pages')).toBeVisible();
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
            await expect(page.locator('.dashboard')).toBeVisible();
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
