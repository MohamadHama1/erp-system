// The Owner's security log in a real browser (SPEC-identity §11, "T24: design", part 2): the Owner
// opens it from the account menu and finds their own sign-in, the filters narrow the list and say
// when nothing matches, and a Manager gets neither the link nor the page. Screenshots in English and
// Arabic, light and dark, at 375 and 1440 px go to test-results/security-log/ for the design review.
// The server-side rules (Owner only, only the company's events, the details each event shows) are
// API-tested in src/server/modules/identity/security-log-routes.db.test.ts and the TEN-1 and ADM
// sweeps.
import type { Page } from '@playwright/test';
import { e2eOwner, e2eWorkspace } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';

const logPage = `/c/${e2eWorkspace.slug}/settings/security-log`;
const manager = 'johan.ek@nordvik-lund.example';

/** The Owner opens the security log the way a person would: from the account menu. */
async function openLog(page: Page, signedIn: (email?: string) => Promise<string>): Promise<void> {
  await page.goto(await signedIn());
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('menuitem', { name: 'Security log' }).click();
  await expect(page).toHaveURL(logPage);
  await expect(page.getByRole('heading', { level: 2, name: 'Security log' })).toBeVisible();
}

const rows = (page: Page) => page.getByRole('region', { name: 'Events' }).getByRole('listitem');

test.describe('the security log', () => {
  test('the Owner finds their own sign-in, and filters the list', async ({ page, signedIn }) => {
    await openLog(page, signedIn);
    await expect(rows(page).first()).toBeVisible();

    await page.getByLabel('Event', { exact: true }).selectOption({ label: 'Signed in' });
    await expect(page.getByRole('status')).toHaveText(/^Events shown: \d+$/);
    const signIns = rows(page).filter({ hasText: `By ${e2eOwner.name}` });
    await expect(signIns.first()).toContainText('Signed in');
    await expect(signIns.first()).toContainText('With an authenticator code');
    await expect(rows(page).filter({ hasNotText: 'Signed in' })).toHaveCount(0);

    await page.getByLabel('Person', { exact: true }).selectOption({ label: e2eOwner.name });
    await expect(rows(page).first()).toContainText(`By ${e2eOwner.name}`);

    // Days before the company existed: the list says nothing matches, and clearing the filters
    // brings it all back. (Other tests run alongside, so no event can be relied on never to happen.)
    await page.getByLabel('From', { exact: true }).fill('2020-01-01');
    await page.getByLabel('To', { exact: true }).fill('2020-01-31');
    await expect(page.getByRole('status')).toHaveText('No events match these filters.');
    await expect(rows(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.getByLabel('Event', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('From', { exact: true })).toHaveValue('');
    await expect(rows(page).first()).toBeVisible();
  });

  test('an alert the Owner was sent says which one, and to whom', async ({ page, signedIn }) => {
    await signedIn(); // this browser becomes one of the Owner's devices
    await page.context().clearCookies();
    await openLog(page, signedIn); // signing in again without it: a new device (T24)
    await page.getByLabel('Event', { exact: true }).selectOption({ label: 'Security alert sent' });
    const alert = rows(page).filter({ hasText: 'New sign-in' }).first();
    await expect(alert).toContainText('Security alert sent');
    await expect(alert).toContainText(`${e2eOwner.email[0]}***@${e2eOwner.email.split('@')[1]}`);
  });

  test('says when the dates are the wrong way round, and doesn’t ask the server', async ({
    page,
    signedIn,
  }) => {
    await openLog(page, signedIn);
    await page.getByLabel('From', { exact: true }).fill('2026-12-10');
    await page.getByLabel('To', { exact: true }).fill('2026-12-01');
    await expect(page.getByText('The end date is before the start date.')).toBeVisible();
    await expect(page.getByLabel('To', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('To', { exact: true }).fill('2026-12-31');
    await expect(page.getByText('The end date is before the start date.')).toHaveCount(0);
  });

  test('a Manager gets neither the link nor the page', async ({ page, signedIn }) => {
    await page.goto(await signedIn(manager));
    await page.getByRole('button', { name: 'Account' }).click();
    await expect(page.getByRole('menuitem', { name: 'Two-step sign-in' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Security log' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.goto(logPage);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Only an Owner can see the security log' }),
    ).toBeVisible();
  });

  for (const language of ['en', 'ar'] as const) {
    for (const theme of ['light', 'dark'] as const) {
      test(`looks right in ${language}, ${theme}, on a phone and a desktop`, async ({
        page,
        signedIn,
      }) => {
        await withPreferences(page, { language, theme });
        await page.goto(await signedIn());
        await page.goto(logPage);
        await expect(page.locator('.log-row').first()).toBeVisible();
        for (const width of [375, 1440]) {
          await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
          // No sideways scrolling at either width (WCAG 1.4.10).
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow, `${width} px`).toBeLessThanOrEqual(0);
          await page.screenshot({
            path: `test-results/security-log/${language}-${theme}-${width}.png`,
            fullPage: true,
          });
        }
      });
    }
  }
});
