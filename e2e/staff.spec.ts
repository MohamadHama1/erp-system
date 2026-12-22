// Employee profiles in a real browser (SPEC-staff §3, §13, §16, T34):
// - an Owner fills in someone's work details, sees what's wrong next to each field, is asked before
//   leaving with unsaved changes, and never overwrites someone else's change;
// - a Manager sees their team and changes nothing but their own phone number;
// - an Employee's staff page is their own, and a colleague's looks like one that doesn't exist;
// - the pages fit a phone in Arabic, with one card per person.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own. The server's rules are tested in src/server/modules/staff/
// and tests/tenancy.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { freshCompany, freshPerson, signIn } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';

async function axeViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  return results.violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );
}

async function fitsTheScreen(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
}

/** The names on the list, top to bottom. */
const listed = (page: Page) => page.getByRole('table').getByRole('link');
/** One of the work details on a profile, by its name. */
const detail = (page: Page, term: string) =>
  page.getByRole('definition').and(page.locator(`dt:text-is("${term}") + dd`));

/** A company with an Owner, a Manager and two Employees, all with 2FA on. */
async function companyWithStaff(country: 'SE' | 'DE' = 'SE') {
  const company = await freshCompany({ country });
  const member = (name: string, role: 'manager' | 'employee') =>
    freshPerson({ workspace: company.slug, twoFactor: true, name, role });
  return {
    ...company,
    staff: `/c/${company.slug}/staff`,
    johan: await member('Johan Ek', 'manager'),
    layla: await member('Layla Haddad', 'employee'),
    omar: await member('Omar Haddadi', 'employee'),
  };
}

/** Chooses someone's manager as the page's Owner, through the form. */
async function setManager(page: Page, staff: string, name: string, manager: string) {
  await page.goto(staff);
  await listed(page).filter({ hasText: name }).click();
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Manager').selectOption({ label: manager });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The changes are saved.')).toBeVisible();
}

test.describe('staff', () => {
  test('an Owner fills in someone’s work details', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await companyWithStaff();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(company.staff);
    await expect(page).toHaveTitle('Staff & leave · ERP System');
    await expect(listed(page)).toHaveText([
      'Johan Ek',
      'Layla Haddad',
      company.owner.name,
      'Omar Haddadi',
    ]);
    await expect(page.getByText('People: 4 · Without a manager: 3')).toBeVisible();
    await expect(page.getByRole('table').getByText('Needs a manager')).toHaveCount(3);
    expect(await axeViolations(page)).toEqual([]);

    // Layla's profile, with the law's leave and nothing else yet.
    await listed(page).filter({ hasText: 'Layla' }).click();
    await expect(page).toHaveTitle('Layla Haddad · ERP System');
    await expect(detail(page, 'Leave days a year')).toHaveText('25');
    await expect(detail(page, 'Position')).toHaveText('Not filled in');
    await expect(detail(page, 'Manager')).toHaveText(
      `Nobody yet. The Owners of ${company.name} stand in until then.`,
    );
    expect(await axeViolations(page)).toEqual([]);

    // What's wrong shows next to its field, and the first such field has the focus.
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page).toHaveTitle('Edit Layla Haddad · ERP System');
    const manager = page.getByLabel('Manager');
    // Only people who can be her manager are offered.
    await expect(manager.getByRole('option')).toHaveText([
      'Nobody yet',
      'Johan Ek',
      company.owner.name,
    ]);
    const leave = page.getByLabel('Leave days a year');
    const phone = page.getByLabel('Phone');
    await leave.fill('24.5');
    await phone.fill('call me');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(leave).toBeFocused();
    await expect(leave).toHaveAccessibleDescription(/The law gives at least 25 days\./);
    await expect(phone).toHaveAccessibleDescription(/^Use 5 to 30 digits/);
    expect(await axeViolations(page)).toEqual([]);
    await leave.fill('27.3');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(leave).toHaveAccessibleDescription(/Enter whole or half days, like 27\.5\./);
    // A half-typed date isn't saved as no date.
    const startDate = page.getByLabel('Start date');
    await startDate.focus();
    await page.keyboard.press('1');
    await leave.fill('27,5');
    await phone.fill('+46 (0)70-174 06 05');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(startDate).toBeFocused();
    await expect(startDate).toHaveAccessibleDescription(/^Enter a whole date/);

    // Leaving with unsaved changes asks first.
    await page.getByRole('link', { name: 'Cancel' }).click();
    const question = page.getByRole('dialog', { name: 'Leave without saving?' });
    await expect(question).toBeVisible();
    await question.getByRole('button', { name: 'Keep editing' }).click();
    await expect(question).toBeHidden();

    await startDate.fill('2023-01-09');
    await page.getByLabel('Position').fill('Projektkoordinator');
    await manager.selectOption({ label: 'Johan Ek' });
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('The changes are saved.')).toBeVisible();
    await expect(detail(page, 'Position')).toHaveText('Projektkoordinator');
    await expect(detail(page, 'Manager')).toHaveText('Johan Ek');
    await expect(detail(page, 'Start date')).toHaveText('January 9, 2023');
    await expect(detail(page, 'Leave days a year')).toHaveText('27.5');
    await expect(page.getByRole('link', { name: '+46 (0)70-174 06 05' })).toHaveAttribute(
      'href',
      'tel:+46701740605',
    );
    expect(await axeViolations(page)).toEqual([]);
    // Said once: a reload doesn't say it again.
    await page.reload();
    await expect(detail(page, 'Manager')).toHaveText('Johan Ek');
    await expect(page.getByText('The changes are saved.')).toHaveCount(0);

    await page.getByRole('link', { name: 'Staff & leave' }).last().click();
    await expect(page.getByText('People: 4 · Without a manager: 2')).toBeVisible();

    // An Owner has no manager to choose.
    await listed(page).filter({ hasText: company.owner.name }).click();
    await expect(detail(page, 'Manager')).toHaveText('None. Owners don’t have a manager.');
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page.getByLabel('Position')).toBeVisible();
    await expect(page.getByLabel('Manager')).toHaveCount(0);

    // The change is in the security log, by its fields' names only.
    await page.goto(`/c/${company.slug}/settings/security-log`);
    await expect(
      page.getByRole('listitem').filter({ hasText: 'Work details changed' }).first(),
    ).toBeVisible();
    await expect(page.getByText('Projektkoordinator')).toHaveCount(0);
  });

  test('nobody’s change is overwritten', async ({ page, browser, baseURL }) => {
    const company = await companyWithStaff();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(company.staff);
    await listed(page).filter({ hasText: 'Omar' }).click();
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('Position').fill('Målare');

    // Omar adds his number meanwhile.
    const other = await browser.newContext({ baseURL: baseURL ?? '' });
    const omars = await other.newPage();
    await signIn(omars, baseURL ?? '', company.omar.email, company.slug);
    await omars.goto(company.staff);
    await omars.getByRole('button', { name: 'Add your number' }).click();
    await omars.getByLabel('Your phone number at work').fill('040-628 04 12');
    await omars.getByRole('button', { name: 'Save' }).click();
    await expect(omars.getByText('Your number is saved.')).toBeVisible();
    await other.close();

    await page.getByRole('button', { name: 'Save' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toBeFocused();
    await expect(alert).toContainText('Someone else changed these details');
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Replace mine with the current version' }).click();
    await expect(page.getByLabel('Phone')).toHaveValue('040-628 04 12');
    await expect(page.getByLabel('Position')).toHaveValue('');
    await page.getByLabel('Position').fill('Målare');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(detail(page, 'Position')).toHaveText('Målare');
    await expect(detail(page, 'Phone')).toHaveText('040-628 04 12');
  });

  test('a Manager sees their team, and changes only their own number', async ({
    page,
    browser,
    baseURL,
  }) => {
    const company = await companyWithStaff();
    const owners = await browser.newContext({ baseURL: baseURL ?? '' });
    const owner = await owners.newPage();
    await signIn(owner, baseURL ?? '', company.owner.email, company.slug);

    await signIn(page, baseURL ?? '', company.johan.email, company.slug);
    await page.goto(company.staff);
    await expect(listed(page)).toHaveText(['Johan Ek']);
    await expect(page.getByText('Nobody has you as their manager yet.')).toBeVisible();

    await setManager(owner, company.staff, 'Layla Haddad', 'Johan Ek');
    await page.reload();
    await expect(listed(page)).toHaveText(['Johan Ek', 'Layla Haddad']);
    await listed(page).filter({ hasText: 'Layla' }).click();
    await expect(detail(page, 'Manager')).toHaveText('Johan Ek');
    await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /your number/ })).toHaveCount(0);
    const laylas = page.url();

    // Someone outside the team, by address: the same as someone who doesn't exist.
    await owner.goto(company.staff);
    await listed(owner).filter({ hasText: 'Omar' }).click();
    await expect(owner).toHaveTitle('Omar Haddadi · ERP System');
    await page.goto(owner.url());
    await expect(page.getByRole('heading', { name: 'Profile not found' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await page.goto(`${laylas}/edit`);
    await expect(
      page.getByRole('heading', { name: 'You can’t change work details' }),
    ).toBeVisible();

    // Their own number, on their own page.
    await page.goto(company.staff);
    await listed(page).filter({ hasText: 'Johan' }).click();
    await page.getByRole('button', { name: 'Add your number' }).click();
    const phone = page.getByLabel('Your phone number at work');
    await expect(phone).toBeFocused();
    await phone.fill('nope');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(phone).toHaveAccessibleDescription(/Use 5 to 30 digits/);
    await page.keyboard.press('Escape');
    const add = page.getByRole('button', { name: 'Add your number' });
    await expect(add).toBeFocused();
    await add.click();
    await phone.fill('070-174 06 32');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Change your number' })).toBeFocused();
    await expect(page.getByText('Your number is saved.')).toBeVisible();

    // Another manager for Layla, and she's gone from here.
    await setManager(owner, company.staff, 'Layla Haddad', company.owner.name);
    await page.goto(laylas);
    await expect(page.getByRole('heading', { name: 'Profile not found' })).toBeVisible();
    await owners.close();
  });

  test('an Employee’s staff page is their own', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await companyWithStaff('DE');
    await signIn(page, baseURL ?? '', company.layla.email, company.slug);
    await page.goto(company.staff);
    await expect(page.getByRole('heading', { level: 2, name: 'Layla Haddad' })).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    // Germany's minimum for a five-day week.
    await expect(detail(page, 'Leave days a year')).toHaveText('20');
    await expect(
      page.getByText(`Only you, your manager and the Owners of ${company.name} can see this.`),
    ).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    await page.getByRole('button', { name: 'Add your number' }).click();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByLabel('Your phone number at work').fill('0171 3920043');
    await page.getByRole('link', { name: 'How the company uses your data' }).click();
    const question = page.getByRole('dialog', { name: 'Leave without saving?' });
    await question.getByRole('button', { name: 'Keep editing' }).click();
    await expect(question).toBeHidden();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('link', { name: '0171 3920043' })).toHaveAttribute(
      'href',
      'tel:01713920043',
    );
    await page.getByRole('link', { name: 'How the company uses your data' }).click();
    await expect(page.getByRole('heading', { level: 3, name: 'Your work details' })).toBeVisible();
  });

  test('the pages fit a phone in Arabic, with one card per person', async ({ page, baseURL }) => {
    await withPreferences(page, { language: 'ar', theme: 'dark' });
    await page.setViewportSize({ width: 375, height: 812 });
    const company = await companyWithStaff();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(company.staff);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(listed(page)).toHaveCount(4);
    // Cards: the email is under the name, not beside it. Screen readers keep the table.
    const first = page.getByRole('table').getByRole('row').nth(1);
    const name = await first.getByRole('cell').nth(0).boundingBox();
    const contact = await first.getByRole('cell').nth(1).boundingBox();
    expect(contact?.y ?? 0).toBeGreaterThan(name?.y ?? 0);
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    await listed(page).filter({ hasText: 'Layla' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Layla Haddad' })).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    await page.getByRole('link', { name: 'تعديل' }).click();
    // Arabic digits, as an Arabic keyboard types them.
    const leave = page.getByLabel('أيام الإجازة في السنة');
    await leave.fill('٢٤');
    await page.getByRole('button', { name: 'حفظ' }).click();
    await expect(leave).toBeFocused();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await leave.fill('٢٧٫٥');
    await page.getByRole('button', { name: 'حفظ' }).click();
    await expect(page.getByText('حُفظت التغييرات.')).toBeVisible();
  });
});
