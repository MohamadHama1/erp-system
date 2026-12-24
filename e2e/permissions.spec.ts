// The permission matrix in a real browser (app.md §5, SPEC-identity "T23: design"): the menu shows
// each role only the pages it may open, and a page opened by its address says the role can't use
// it. Hiding is only a convenience: the server refuses on its own, which tests/access.db.test.ts
// checks for every route.
import type { Page } from '@playwright/test';
import { e2eWorkspace, freshPerson } from './accounts.ts';
import { expect, test } from './fixtures.ts';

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
      page.getByRole('heading', { level: 2, name: 'Coming in a later step' }),
    ).toBeVisible();
  });

  test('the Owner sees every page', async ({ page, signedIn }) => {
    await page.goto(await signedIn());
    await expectMenu(page, ['Dashboard', 'Quotes', 'Invoices', 'Reports', 'Settings'], []);
  });
});
