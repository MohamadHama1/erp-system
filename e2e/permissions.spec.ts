// The permission matrix in a real browser (app.md §5, SPEC-identity "T23: design"): the menu shows
// each role only the pages it may open, and a page opened by its address says the role can't use
// it. Hiding is only a convenience: the server refuses on its own, which tests/access.db.test.ts
// checks for every route. Settings, which only an Owner has, leads to its three pages.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { e2eWorkspace, freshPerson } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';

const home = `/c/${e2eWorkspace.slug}`;
const manager = 'johan.ek@nordvik-lund.example';

const menu = (page: Page) => page.getByRole('navigation', { name: 'Main navigation' });

async function expectMenu(page: Page, shown: string[], hidden: string[]): Promise<void> {
  for (const name of shown) await expect(menu(page).getByRole('link', { name })).toBeVisible();
  for (const name of hidden) await expect(menu(page).getByRole('link', { name })).toHaveCount(0);
}

test.describe('the menu follows the role', () => {
  test('an Employee sees only their pages, and is told when they open another', async ({
    page,
    signedIn,
  }) => {
    const person = await freshPerson({ twoFactor: true });
    await page.goto(await signedIn(person.email));
    await expectMenu(
      page,
      ['Dashboard', 'Tasks', 'Projects', 'Customers', 'Expenses', 'Calendar', 'Staff'],
      ['Quotes', 'Invoices', 'Reports', 'Settings'],
    );
    // With Settings gone, the "Other" group has nothing left, so it goes too.
    await expect(menu(page).getByRole('heading', { name: 'Other' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Account' }).click();
    await expect(page.getByRole('menuitem', { name: 'Two-step sign-in' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Members' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.goto(`${home}/invoices`);
    await expect(
      page.getByRole('heading', { level: 2, name: 'You can’t open this page' }),
    ).toBeVisible();
    await expect(
      page.getByText(
        `Invoices isn’t part of the Employee role in ${e2eWorkspace.name}. If you need it, ask an Owner.`,
      ),
    ).toBeVisible();

    // The members page asks the server, which refuses (403).
    await page.goto(`${home}/settings/members`);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Only an Owner can manage members' }),
    ).toBeVisible();
  });

  test('a Manager sees the sales and reports pages, but not Settings or Members', async ({
    page,
    signedIn,
  }) => {
    await page.goto(await signedIn(manager));
    await expectMenu(
      page,
      ['Dashboard', 'Customers', 'Quotes', 'Invoices', 'Expenses', 'Reports', 'Staff'],
      ['Settings'],
    );
    await page.getByRole('button', { name: 'Account' }).click();
    await expect(page.getByRole('menuitem', { name: 'Members' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.goto(`${home}/invoices`);
    await expect(page.getByRole('link', { name: 'New invoice' })).toBeVisible();
    await page.goto(`${home}/reports`);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Open invoices by age' }),
    ).toBeVisible();

    await page.goto(`${home}/settings`);
    await expect(
      page.getByText(
        `Settings isn’t part of the Manager role in ${e2eWorkspace.name}. If you need it, ask an Owner.`,
      ),
    ).toBeVisible();
    await expect(page.getByRole('main').getByRole('link')).toHaveCount(0);
  });

  test('the Owner sees every page', async ({ page, signedIn }) => {
    await page.goto(await signedIn());
    await expectMenu(page, ['Dashboard', 'Quotes', 'Invoices', 'Reports', 'Settings'], []);
  });
});

test.describe('Settings', () => {
  test('leads the Owner to the company, the members and the security log', async ({
    page,
    signedIn,
  }) => {
    await page.goto(await signedIn());
    for (const [name, path] of [
      ['Company details', 'company'],
      ['Members', 'members'],
      ['Security log', 'security-log'],
    ] as const) {
      await menu(page).getByRole('link', { name: 'Settings' }).click();
      await expect(page).toHaveURL(`${home}/settings`);
      await expect(page).toHaveTitle('Settings · ERP System');
      await page.getByRole('main').getByRole('link', { name }).click();
      await expect(page).toHaveURL(`${home}/settings/${path}`);
      await expect(page.getByRole('main').getByRole('heading', { level: 2, name })).toBeVisible();
    }
  });

  for (const [width, language, name] of [
    [1440, 'en', 'Security log'],
    [360, 'de', 'Sicherheitsprotokoll'],
    [360, 'ar', 'سجل الأمان'],
  ] as const) {
    test(`fits ${width} px in ${language}`, async ({ page, signedIn }) => {
      await page.setViewportSize({ width, height: 800 });
      await withPreferences(page, { language });
      await page.goto(`${await signedIn()}/settings`);
      await expect(page.getByRole('main').getByRole('link', { name })).toBeVisible();
      await expect(page.getByRole('main').getByRole('link')).toHaveCount(3);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map(({ id }) => id)).toEqual([]);
    });
  }
});
