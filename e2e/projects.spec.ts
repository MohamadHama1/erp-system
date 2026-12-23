// Projects in a real browser (SPEC-tasks §15, T38):
// - an Owner creates, edits, finishes, reopens, archives, restores and deletes a project;
// - the customer is found by typing and chosen with the keyboard or a tap, and the search text never
//   reaches an address;
// - an Employee sees the projects they're on, and can change nothing;
// - nobody's change is overwritten, by the form or by a button on a page that's behind;
// - someone switched off stays on a project, marked, and someone who can't be chosen is said;
// - deleting a customer says which projects stay;
// - the pages fit a phone in Arabic, with one card per project.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own. The server's rules are tested in src/server/modules/tasks/
// and tests/tenancy.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  e2eCode,
  freshCompany,
  freshPerson,
  giveCustomers,
  giveProjects,
  signIn,
  switchOff,
} from './accounts.ts';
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

const people = (page: Page) =>
  page.getByRole('region', { name: 'People on it' }).getByRole('listitem');

/** Creates a project through the form, and ends on its page. */
async function create(page: Page, slug: string, name: string, members: string[]): Promise<string> {
  await page.goto(`/c/${slug}/projects/new`);
  await page.getByLabel('Name').fill(name);
  for (const member of members) await page.getByRole('checkbox', { name: member }).check();
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByText(`${name} is created.`)).toBeVisible();
  return page.url();
}

test.describe('projects', () => {
  test('an Owner creates, edits, finishes, archives, restores and deletes a project', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await freshPerson({ workspace: company.slug, name: 'Noah Berg' });
    await freshPerson({ workspace: company.slug, name: 'Åsa Lind', role: 'manager' });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/projects`;
    await page.goto(home);
    await expect(page).toHaveTitle('Projects · ERP System');
    await expect(page.getByRole('heading', { level: 2, name: 'No active projects' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // Create: everything that's wrong shows at once, and the first wrong field has the focus.
    await page.getByRole('link', { name: 'New project' }).click();
    await expect(page).toHaveURL(`${home}/new`);
    await expect(page).toHaveTitle('New project · ERP System');
    const name = page.getByLabel('Name');
    const description = page.getByLabel('Description');
    const customer = page.getByRole('combobox', { name: 'Customer' });
    await expect(description).toHaveAccessibleDescription(
      'Everyone on the project can read this. Leave out health and other private details.',
    );
    await description.fill('å'.repeat(2050));
    await customer.fill('Kafé');
    await customer.press('Escape');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription('Enter a name.');
    await expect(description).toHaveAccessibleDescription(
      /holds 2,000 characters, and this one has 2,050/,
    );
    await expect(customer).toHaveAccessibleDescription(/Choose a customer from the list/);
    expect(await axeViolations(page)).toEqual([]);

    await name.fill('Uteservering');
    await description.fill('Sex runda bord.\nTolv stolar som går att stapla.');
    await customer.fill('masen');
    await page.getByRole('option', { name: /Kafé Måsen i Malmö/ }).click();
    // The names are in the reader's own order (Å with A in English), and there's nothing else.
    await expect(page.getByRole('group', { name: 'People' }).locator('label')).toHaveText([
      'Åsa Lind',
      company.owner.name,
      'Noah Berg',
    ]);
    await page.getByRole('checkbox', { name: 'Noah Berg' }).check();
    await page.getByRole('checkbox', { name: 'Åsa Lind' }).check();
    await page.getByRole('button', { name: 'Create project' }).click();

    // Its page.
    await expect(page).toHaveURL(new RegExp(`${home}/[0-9a-f-]{36}$`));
    await expect(page).toHaveTitle('Uteservering · ERP System');
    await expect(page.getByText('Uteservering is created.')).toBeVisible();
    await expect(page.getByText('Active', { exact: true })).toBeVisible();
    await expect(page.getByText('Sex runda bord.')).toHaveText(
      'Sex runda bord.\nTolv stolar som går att stapla.',
      { useInnerText: true },
    );
    await expect(people(page)).toHaveText(['Åsa Lind', 'Noah Berg']);
    await expect(page.getByText(`Created by ${company.owner.name} on`)).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    // Said once: a reload doesn't say it again.
    await page.reload();
    await expect(page.getByRole('heading', { level: 2, name: 'Uteservering' })).toBeVisible();
    await expect(page.getByText('Uteservering is created.')).toHaveCount(0);
    await page.getByRole('link', { name: 'Kafé Måsen i Malmö' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Kafé Måsen i Malmö' })).toBeVisible();
    await page.goBack();

    // Edit.
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page).toHaveTitle('Edit Uteservering · ERP System');
    await expect(page.getByRole('checkbox', { name: 'Noah Berg' })).toBeChecked();
    await page.getByRole('checkbox', { name: 'Noah Berg' }).uncheck();
    await name.fill('Uteserveringen');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(people(page)).toHaveText(['Åsa Lind']);

    // The list says whom it's for and who's on it.
    await page.goto(home);
    await expect(page.getByText('Projects: 1')).toBeVisible();
    await expect(page.getByRole('columnheader')).toHaveText([
      'Name',
      'Customer',
      'People',
      'Open tasks',
    ]);
    await expect(page.getByRole('row').nth(1)).toContainText('Kafé Måsen i Malmö');
    await expect(page.getByRole('row').nth(1)).toContainText('Åsa Lind');
    expect(await axeViolations(page)).toEqual([]);
    await listed(page).click();

    // Done, and open again.
    await page.getByRole('button', { name: 'Mark as done' }).click();
    await expect(page.getByText('Uteserveringen is done.')).toBeFocused();
    await expect(page.locator('.member-tag', { hasText: 'Done' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit' })).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Projects' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'No active projects' })).toBeVisible();
    const statuses = page.getByRole('navigation', { name: 'Projects by status' });
    await statuses.getByRole('link', { name: 'Done' }).click();
    await expect(page).toHaveURL(`${home}?status=done`);
    await expect(listed(page)).toHaveText(['Uteserveringen']);
    await listed(page).click();
    await page.getByRole('button', { name: 'Reopen' }).click();
    await expect(page.getByText('Uteserveringen is active again.')).toBeVisible();
    // Back to the list as it was left: the finished ones, where there are none now.
    await page.getByRole('main').getByRole('link', { name: 'Projects' }).click();
    await expect(page).toHaveURL(`${home}?status=done`);
    await expect(
      page.getByRole('heading', { level: 2, name: 'No finished projects' }),
    ).toBeVisible();
    await statuses.getByRole('link', { name: 'Active' }).click();
    await listed(page).click();

    // Archive: readable, and no longer editable until it's restored.
    const more = page.getByRole('button', { name: 'More actions for Uteserveringen' });
    await more.click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await expect(
      page.getByText('Uteserveringen is archived and no longer in the list.'),
    ).toBeFocused();
    await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    const its = page.url();
    await page.goto(`${its}/edit`);
    await expect(page.getByText('Restore it first, then edit.')).toBeVisible();
    await page.getByRole('link', { name: 'Open the project' }).click();
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect(page.getByText('Uteserveringen is active again.')).toBeVisible();

    // Delete, after a question that has the focus, and gives it back.
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    const question = page.getByRole('heading', { name: 'Delete Uteserveringen?' });
    await expect(question).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Keep it' }).click();
    await expect(question).toHaveCount(0);
    await expect(more).toBeFocused();
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete project' }).click();
    await expect(page).toHaveURL(home);
    await expect(page.getByText('Uteserveringen was deleted.')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 2, name: 'No active projects' })).toBeVisible();
    await expect(page.getByText('Uteserveringen was deleted.')).toHaveCount(0);
    await page.goto(its);
    await expect(page.getByRole('heading', { level: 2, name: 'Project not found' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });

  test('a customer is found by typing and chosen with the keyboard, never in an address', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const addresses: string[] = [];
    page.on('request', (request) => addresses.push(request.url()));
    await page.goto(`/c/${company.slug}/projects/new`);
    const customer = page.getByRole('combobox', { name: 'Customer' });
    const options = page.getByRole('option');

    // Nothing opens by itself; the arrow opens it, and all seven are there.
    await customer.focus();
    await expect(options).toHaveCount(0);
    await customer.press('ArrowDown');
    await expect(options).toHaveCount(7);
    await expect(customer).toHaveAttribute('aria-expanded', 'true');
    await expect(options.first()).toHaveAttribute('aria-selected', 'true');
    expect(await axeViolations(page)).toEqual([]);
    await customer.press('ArrowUp');
    await expect(options.last()).toHaveAttribute('aria-selected', 'true');
    await expect(options.last()).toBeInViewport();
    await customer.press('Escape');
    await expect(options).toHaveCount(0);

    // Enter right after typing, while the list is still the one from before, chooses nobody.
    await customer.press('ArrowDown');
    await expect(options).toHaveCount(7);
    await customer.pressSequentially('Öresund');
    await customer.press('Enter');
    await expect(options).toHaveText([/Öresund Bygg ApS/]);
    await expect(customer).toHaveValue('Öresund');

    // Without the accents. Enter picks from the list and doesn't save the form.
    await customer.fill('OBERG');
    await expect(options).toHaveText([/Kafé Måsen i Malmö/]);
    await customer.press('Enter');
    const remove = page.getByRole('button', { name: 'Remove Kafé Måsen i Malmö' });
    await expect(remove).toBeFocused();
    await expect(customer).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);

    // Clicking the field's name takes nobody off.
    await page.getByText('Customer', { exact: true }).click();
    await expect(remove).toBeVisible();
    await remove.click();
    await expect(customer).toBeFocused();
    await expect(customer).toHaveValue('');

    await customer.fill('nobody here');
    await expect(page.getByText('No customers match.').first()).toBeVisible();
    // Leaving the field closes the list.
    await page.getByLabel('Name').click();
    await expect(page.getByText('No customers match.')).toHaveCount(0);
    expect(addresses.filter((address) => /oberg|nobody/i.test(address))).toEqual([]);
  });

  test('an Employee sees the projects they’re on, and changes nothing', async ({
    page,
    browser,
    baseURL,
  }) => {
    const company = await freshCompany();
    const noah = await freshPerson({
      workspace: company.slug,
      name: 'Noah Berg',
      twoFactor: true,
    });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const his = await create(page, company.slug, 'Uteservering', ['Noah Berg']);
    const other = await create(page, company.slug, 'Bokslut', []);

    const theirs = await browser.newContext({ baseURL: baseURL ?? '' });
    const window = await theirs.newPage();
    await signIn(window, baseURL ?? '', noah.email, company.slug);
    await window.goto(`/c/${company.slug}/projects`);
    await expect(listed(window)).toHaveText(['Uteservering']);
    await expect(window.getByRole('link', { name: 'New project' })).toHaveCount(0);
    await listed(window).click();
    await expect(people(window)).toHaveText(['Noah Berg']);
    // Whoever created it isn't on it, so they aren't named.
    await expect(window.getByText(/^Created /)).toHaveText(/^Created [A-Z][a-z]+ \d+, \d{4}$/);
    // Only the choice between the tasks as a list and as a board.
    await expect(window.getByRole('main').getByRole('button')).toHaveText(['List', 'Board']);
    await expect(window.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    expect(await axeViolations(window)).toEqual([]);

    // By address: the edit page says who can, and another project isn't there.
    for (const address of [`${his}/edit`, `/c/${company.slug}/projects/new`]) {
      await window.goto(address);
      await expect(
        window.getByRole('heading', { level: 2, name: 'You can’t change projects' }),
      ).toBeVisible();
      await expect(window.getByRole('textbox')).toHaveCount(0);
    }
    await window.goto(other);
    await expect(
      window.getByRole('heading', { level: 2, name: 'Project not found' }),
    ).toBeVisible();
    await window.goto(`/c/${company.slug}/projects?status=done`);
    await expect(
      window.getByRole('heading', { level: 2, name: 'No finished projects' }),
    ).toBeVisible();
    await theirs.close();
  });

  test('a change someone else made meanwhile is never overwritten', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const its = await create(page, company.slug, 'Bokslut', []);
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('Name').fill('Bokslutet');

    // The same project in another window, saved first.
    const other = await page.context().newPage();
    await other.goto(`${its}/edit`);
    await other.getByLabel('Description').fill('Till revisorn i mars.');
    await other.getByRole('button', { name: 'Save' }).click();
    await expect(other.getByText('Saved.')).toBeVisible();

    await page.getByRole('button', { name: 'Save' }).click();
    const conflict = page.getByRole('alert');
    await expect(conflict).toContainText('Someone else changed this project');
    await expect(conflict).toBeFocused();
    await expect(page.getByLabel('Name')).toHaveValue('Bokslutet');
    expect(await axeViolations(page)).toEqual([]);
    await conflict.getByRole('button', { name: 'Replace mine with the current version' }).click();
    await expect(page.getByLabel('Name')).toHaveValue('Bokslut');
    await expect(page.getByLabel('Description')).toHaveValue('Till revisorn i mars.');
    await expect(page.getByText('This is the current version.')).toBeVisible();

    // Leaving with unsaved changes asks first, and saving doesn't.
    await page.getByLabel('Name').fill('Bokslutet');
    await page.getByRole('link', { name: 'Cancel' }).click();
    const leaving = page.getByRole('dialog', { name: 'Leave without saving?' });
    await expect(leaving).toBeVisible();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();

    // A page that's behind: archived there, so "Mark as done" here changes nothing and shows it.
    await other.goto(its);
    await other.getByRole('button', { name: 'More actions for Bokslutet' }).click();
    await other.getByRole('menuitem', { name: 'Archive' }).click();
    await expect(other.getByText('Bokslutet is archived')).toBeVisible();
    await page.getByRole('button', { name: 'Mark as done' }).click();
    await expect(page.getByRole('alert')).toContainText('Someone else changed this project');
    await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible();
    await expect(page.getByText('Archived', { exact: true })).toBeVisible();
  });

  test('someone switched off stays, marked, and someone who can’t be chosen is said', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    const noah = await freshPerson({ workspace: company.slug, name: 'Noah Berg' });
    const sara = await freshPerson({ workspace: company.slug, name: 'Sara Ek' });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await create(page, company.slug, 'Bokslut', ['Noah Berg']);
    await switchOff(noah.email);
    await page.reload();
    await expect(people(page)).toHaveText([/Noah Berg\s*Switched off/]);

    // He stays when something else is saved. Sara goes while the form is open.
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page.getByRole('checkbox', { name: /Noah Berg/ })).toBeChecked();
    await page.getByRole('checkbox', { name: 'Sara Ek' }).check();
    await switchOff(sara.email);
    await page.getByLabel('Name').fill('Bokslutet');
    await page.getByRole('button', { name: 'Save' }).click();
    const choices = page.getByRole('group', { name: 'People' });
    await expect(choices).toBeFocused();
    await expect(choices).toHaveAccessibleDescription(/can’t be added any more/);
    await expect(page.getByRole('checkbox', { name: 'Sara Ek' })).toHaveCount(0);
    await expect(page.getByLabel('Name')).toHaveValue('Bokslutet');
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(people(page)).toHaveText([/Noah Berg\s*Switched off/]);
  });

  test('a long list has pages, and the back button turns them', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await giveProjects(company.slug, 60);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/projects`;
    await page.goto(home);
    const pages = page.getByRole('navigation', { name: 'Pages' });
    await expect(pages).toContainText('1–50 of 60');
    await pages.getByRole('button', { name: 'Next' }).click();
    await expect(page).toHaveURL(`${home}?page=2`);
    await expect(listed(page)).toHaveCount(10);
    await expect(page.getByRole('region', { name: 'Project list' })).toBeFocused();
    await page.goBack();
    await expect(listed(page)).toHaveCount(50);
    // A page past the end is the last one.
    await page.goto(`${home}?page=9`);
    await expect(page).toHaveURL(`${home}?page=2`);
    await expect(listed(page)).toHaveCount(10);
  });

  test('deleting a customer says which projects stay, without the link', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/projects/new`);
    await page.getByLabel('Name').fill('Uteservering');
    await page.getByRole('combobox', { name: 'Customer' }).fill('Öresund');
    await page.getByRole('option', { name: /Öresund Bygg ApS/ }).click();
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByText('Uteservering is created.')).toBeVisible();
    const its = page.url();

    await page.getByRole('link', { name: 'Öresund Bygg ApS' }).click();
    await page.getByRole('button', { name: 'More actions for Öresund Bygg ApS' }).click();
    await page.getByRole('menuitem', { name: 'Delete permanently' }).click();
    const code = page.getByLabel('Code from your authenticator app');
    const staying = page.getByRole('link', { name: 'Uteservering' });
    await expect(staying.or(code)).toBeVisible();
    await expect(staying).toHaveAttribute('href', new URL(its).pathname);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByLabel('Type the customer’s name to confirm').fill('Öresund Bygg ApS');
    await page.getByRole('button', { name: 'Delete Öresund Bygg ApS' }).click();
    // The deletion needs a fresh code when the sign-in is older than ten minutes.
    const deleted = page.getByText('Öresund Bygg ApS was deleted.');
    await expect(deleted.or(code)).toBeVisible();
    if (await code.isVisible()) {
      await code.fill(e2eCode());
      await page.getByRole('button', { name: 'Confirm' }).click();
    }
    await expect(deleted).toBeVisible();

    await page.goto(its);
    await expect(page.getByRole('heading', { level: 2, name: 'Uteservering' })).toBeVisible();
    await expect(page.getByText('Öresund Bygg ApS')).toHaveCount(0);
  });

  test('the pages fit a phone in Arabic, with one card per project', async ({ page, baseURL }) => {
    await withPreferences(page, { language: 'ar', theme: 'dark' });
    await page.setViewportSize({ width: 375, height: 812 });
    const company = await freshCompany({ country: 'DE' });
    await giveCustomers(company.slug);
    await freshPerson({ workspace: company.slug, name: 'Maximilian von Hohenstein-Rosenberg' });
    await freshPerson({ workspace: company.slug, name: 'Noah Berg' });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/projects`;
    await page.goto(home);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { name: 'لا توجد مشاريع نشطة' })).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    await page.getByRole('link', { name: 'مشروع جديد' }).click();
    await page.getByRole('button', { name: 'إنشاء المشروع' }).click();
    await expect(page.getByText('أدخل اسمًا.')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    // One long word can't widen the page.
    await page.getByLabel('الاسم').fill(`Klimaanlage-${'Donaudampfschifffahrt'.repeat(3)}`);
    await page.getByLabel('الوصف').fill(`${'https://elsewhere.example/'.repeat(4)}\nمرحبًا`);
    await page.getByRole('combobox', { name: 'العميل' }).fill('Kafé');
    await expect(page.getByRole('option')).toHaveCount(1);
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('option').click();
    for (const person of await page.getByRole('checkbox').all()) await person.check();
    expect(await fitsTheScreen(page)).toBe(true);
    await page.getByRole('button', { name: 'إنشاء المشروع' }).click();

    await expect(page.getByRole('heading', { level: 2, name: /^Klimaanlage/ })).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: /^المزيد من الإجراءات/ }).click();
    await page.getByRole('menuitem', { name: 'حذف' }).click();
    await expect(page.getByRole('button', { name: 'حذف المشروع' })).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    // Cards: the customer is under the name, not beside it. Screen readers keep the table.
    await page.goto(home);
    const row = page.getByRole('table').getByRole('row').nth(1);
    const name = await row.getByRole('cell').nth(0).boundingBox();
    const customer = await row.getByRole('cell').nth(1).boundingBox();
    expect(customer?.y ?? 0).toBeGreaterThan(name?.y ?? 0);
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
  });
});
