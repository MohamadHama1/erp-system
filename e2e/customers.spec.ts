// Customers and the notes about them in a real browser (SPEC-customers §12, T32, T33):
// - an Owner adds, finds, tags, edits, archives and restores a customer;
// - the form shows what's wrong, says what saving would remove, asks before it's left with unsaved
//   changes, and never overwrites someone else's change;
// - the search text never reaches the address, and going back finds the same list again;
// - an Employee reads everything but the VAT ID, and can change nothing but their own notes;
// - a note is written, changed and deleted, asked about before it's lost, and loaded in pages;
// - an archived customer's notes can only be read;
// - an Owner exports a customer's data and deletes them;
// - the pages fit a phone in Arabic, with one card per customer.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own. The server's rules are tested in
// src/server/modules/customers/ and tests/tenancy.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { unzip } from '../tests/fixtures/unzip.ts';
import {
  e2eCode,
  freshCompany,
  freshPerson,
  giveCustomers,
  giveNotes,
  signIn,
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

/** The notes on a customer's page, newest first, and the buttons on each. */
const notesOn = (page: Page) => page.getByRole('region', { name: 'Notes' }).getByRole('listitem');
const editOf = (note: Locator) => note.getByRole('button', { name: /^Edit the note from / });
const deleteOf = (note: Locator) => note.getByRole('button', { name: /^Delete the note from / });

test.describe('customers', () => {
  test('an Owner adds, finds, tags, edits, archives and restores a customer', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/customers`;
    await page.goto(home);
    await expect(page).toHaveTitle('Customers · ERP System');
    await expect(page.getByRole('heading', { level: 2, name: 'No customers yet' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    const vatId = page.getByRole('textbox', { name: 'VAT ID' });

    // Add: everything that's wrong shows at once, and the first wrong field has the focus.
    await page.getByRole('link', { name: 'Add your first customer' }).click();
    await expect(page).toHaveURL(`${home}/new`);
    await expect(page).toHaveTitle('Add a customer · ERP System');
    await expect(page.getByLabel('Country')).toHaveValue('SE');
    await page.getByRole('radio', { name: 'Company' }).check();
    await page.getByLabel('Email').fill('nope');
    await page.getByLabel('Country').selectOption({ label: 'Denmark' });
    await vatId.fill('DK123');
    await page.getByRole('button', { name: 'Add customer' }).click();
    const name = page.getByLabel('Company name');
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription('Enter a name.');
    await expect(page.getByLabel('Email')).toHaveAccessibleDescription(/^Enter an email address/);
    await expect(vatId).toHaveAccessibleDescription(/how a VAT ID is written/);
    expect(await axeViolations(page)).toEqual([]);

    await name.fill('Havnens Bageri ApS');
    await page.getByLabel('Contact person').fill('Signe Dahl');
    await page.getByLabel('Email').fill('signe@havnens-bageri.example');
    await page.getByLabel('Phone').fill('+45 (0)32 12 34 56');
    await page.getByLabel('City').fill('København');
    await vatId.fill('DK 12 34 56 78');
    // Enter and a comma each add a tag; one that's only typed is saved too.
    const tags = page.getByRole('combobox', { name: 'Tags' });
    await tags.fill('VIP');
    await tags.press('Enter');
    await tags.pressSequentially('Bakery,');
    await expect(page.getByRole('list', { name: 'Tags' }).getByRole('listitem')).toHaveCount(2);
    await tags.fill('Export');
    await page.getByRole('button', { name: 'Add customer' }).click();

    // Their page, with links to write and call.
    await expect(page).toHaveURL(new RegExp(`${home}/[0-9a-f-]{36}$`));
    await expect(page).toHaveTitle('Havnens Bageri ApS · ERP System');
    await expect(page.getByText('Havnens Bageri ApS is added.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'signe@havnens-bageri.example' })).toHaveAttribute(
      'href',
      'mailto:signe@havnens-bageri.example',
    );
    await expect(page.getByRole('link', { name: '+45 (0)32 12 34 56' })).toHaveAttribute(
      'href',
      'tel:+4532123456',
    );
    await expect(page.getByText('DK12345678')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Check it in the EU’s register' })).toHaveAttribute(
      'rel',
      'noreferrer',
    );
    expect(await axeViolations(page)).toEqual([]);
    // Said once: a reload doesn't say it again.
    await page.reload();
    await expect(page.getByRole('heading', { level: 2, name: 'Havnens Bageri ApS' })).toBeVisible();
    await expect(page.getByText('Havnens Bageri ApS is added.')).toHaveCount(0);

    // A tag opens the list with everyone who has it.
    await page.getByRole('link', { name: 'VIP' }).click();
    await expect(page).toHaveURL(`${home}?tag=VIP`);
    await expect(listed(page)).toHaveText(['Havnens Bageri ApS']);
    await expect(page.getByLabel('Tag', { exact: true })).toHaveValue('VIP');

    // Edit. Turning them into a person says what that removes, and turning back says no more.
    await listed(page).click();
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page).toHaveTitle('Edit Havnens Bageri ApS · ERP System');
    const removes = page.getByText('Saving as a person removes the contact person and the VAT ID.');
    await page.getByRole('radio', { name: 'Person' }).check();
    await expect(removes).toBeVisible();
    await expect(vatId).toHaveCount(0);
    await page.getByRole('radio', { name: 'Company' }).check();
    await expect(removes).toHaveCount(0);
    await expect(vatId).toHaveValue('DK12345678');
    await page.getByLabel('Country').selectOption({ label: 'Norway' });
    await expect(page.getByText('Saving with Norway removes the VAT ID.')).toBeVisible();
    await page.getByLabel('Country').selectOption({ label: 'Denmark' });
    await page.getByRole('button', { name: 'Remove the tag Export' }).click();
    await expect(tags).toBeFocused();
    await page.getByLabel('City').fill('Aarhus');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(page.getByText('Aarhus')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Export', exact: true })).toHaveCount(0);

    // Archive: gone from the list, readable, and no longer editable until they're restored.
    await page.getByRole('button', { name: 'Archive' }).click();
    await expect(
      page.getByText('Havnens Bageri ApS is archived and no longer in the list.'),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    const theirs = page.url();
    await page.goto(`${theirs}/edit`);
    await expect(page.getByText('Restore them first, then edit.')).toBeVisible();
    await page.goto(home);
    await expect(page.getByRole('heading', { level: 2, name: 'No customers yet' })).toBeVisible();
    await page.getByLabel('Status').selectOption({ label: 'Archived' });
    await expect(page).toHaveURL(`${home}?status=archived`);
    await listed(page).click();
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect(page.getByText('Havnens Bageri ApS is back in the list.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit' })).toBeVisible();
    // Back to the list as it was left: the archived ones, where there's nobody now.
    await page.getByRole('main').getByRole('link', { name: 'Customers' }).click();
    await expect(page).toHaveURL(`${home}?status=archived`);
    await expect(
      page.getByRole('heading', { level: 2, name: 'No archived customers' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Show active customers' }).click();
    await expect(listed(page)).toHaveText(['Havnens Bageri ApS']);
  });

  test('searching, filtering and sorting, with the search text kept out of the address', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/customers`;
    await page.goto(home);
    await expect(page.getByText('Customers: 7')).toBeVisible();
    await expect(page.getByRole('columnheader')).toHaveText(['Name', 'Contact', 'City', 'Tags']);
    expect(await axeViolations(page)).toEqual([]);

    // Without the accents, and in any capitals.
    const search = page.getByRole('searchbox', { name: 'Search' });
    await search.fill('OBERG');
    await expect(listed(page)).toHaveText(['Kafé Måsen i Malmö']);
    await expect(page.getByText('Customers: 1')).toBeVisible();
    await expect(page).toHaveURL(home);

    // The customer and back: the same search.
    await listed(page).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Kafé Måsen i Malmö' })).toBeVisible();
    expect(page.url()).not.toMatch(/oberg/i);
    await page.goBack();
    await expect(search).toHaveValue('OBERG');
    await expect(listed(page)).toHaveText(['Kafé Måsen i Malmö']);
    await listed(page).click();
    await page.getByRole('main').getByRole('link', { name: 'Customers' }).click();
    await expect(search).toHaveValue('OBERG');
    await expect(listed(page)).toHaveText(['Kafé Måsen i Malmö']);

    // Nobody matches: one button puts everyone back.
    await search.fill('nobody here');
    await expect(page.getByRole('heading', { level: 2, name: 'No customers match' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Clear the search and filters' }).click();
    await expect(search).toHaveValue('');
    await expect(page.getByText('Customers: 7')).toBeVisible();

    // The filters and the sorting are in the address, so a reload keeps them.
    await page.getByLabel('Type').selectOption({ label: 'People' });
    await expect(listed(page)).toHaveText(['Ingrid Ståhl', 'Maja Zetterlund', 'Omar Haddadi']);
    await page.getByLabel('Sort by').selectOption({ label: 'City, Z to A' });
    await expect(page).toHaveURL(`${home}?kind=person&sort=city&direction=desc`);
    await expect(listed(page)).toHaveText(['Maja Zetterlund', 'Ingrid Ståhl', 'Omar Haddadi']);
    await page.reload();
    await expect(listed(page)).toHaveText(['Maja Zetterlund', 'Ingrid Ståhl', 'Omar Haddadi']);
    await page.getByLabel('Tag', { exact: true }).selectOption({ label: 'Stammis (2)' });
    await expect(listed(page)).toHaveText(['Omar Haddadi']);
  });

  test('a long list has pages, and the back button turns them', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug, 60);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/customers`;
    await page.goto(home);
    const pages = page.getByRole('navigation', { name: 'Pages' });
    await expect(pages).toContainText('1–50 of 60');
    await expect(listed(page)).toHaveCount(50);
    await expect(pages.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await pages.getByRole('button', { name: 'Next' }).click();
    await expect(page).toHaveURL(`${home}?page=2`);
    await expect(pages).toContainText('51–60 of 60');
    await expect(listed(page)).toHaveCount(10);
    await expect(pages.getByRole('button', { name: 'Next' })).toBeDisabled();
    // The keyboard is at the top of the new page, not on a button that can't be used.
    await expect(page.getByRole('region', { name: 'Customer list' })).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await page.goBack();
    await expect(pages).toContainText('1–50 of 60');
    // A page past the end is the last one.
    await page.goto(`${home}?page=9`);
    await expect(page).toHaveURL(`${home}?page=2`);
    await expect(listed(page)).toHaveCount(10);
  });

  test('leaving with unsaved changes asks first, and saving doesn’t', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/customers`;
    await page.goto(home);
    const question = page.getByRole('dialog', { name: 'Leave without saving?' });

    // Nothing typed: nothing to ask.
    await page.getByRole('link', { name: 'Add customer', exact: true }).click();
    await page.getByRole('link', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(home);

    await page.getByRole('link', { name: 'Add customer', exact: true }).click();
    await page.getByLabel('Name').fill('Freja Holmgren');
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(question).toBeVisible();
    await expect(page.getByRole('button', { name: 'Keep editing' })).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    // Escape stays, and so does the button; what was typed is still there.
    await page.keyboard.press('Escape');
    await expect(question).toBeHidden();
    await page.goBack();
    await expect(question).toBeVisible();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page).toHaveURL(`${home}/new`);
    await expect(page.getByLabel('Name')).toHaveValue('Freja Holmgren');
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await page.getByRole('button', { name: 'Leave without saving' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    await page.goto(`${home}/new`);
    await page.getByLabel('Name').fill('Freja Holmgren');
    await page.getByRole('button', { name: 'Add customer' }).click();
    await expect(page.getByText('Freja Holmgren is added.')).toBeVisible();
    await expect(question).toBeHidden();
  });

  test('a change someone else saved meanwhile is never overwritten', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/customers`);
    await page.getByRole('link', { name: 'Maja Zetterlund' }).click();
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('City').fill('Kiruna');

    // The same form in another window, saved first.
    const other = await page.context().newPage();
    await other.goto(page.url());
    await other.getByLabel('City').fill('Luleå');
    await other.getByRole('button', { name: 'Save' }).click();
    await expect(other.getByText('Saved.')).toBeVisible();
    await other.close();

    await page.getByRole('button', { name: 'Save' }).click();
    const conflict = page.getByRole('alert');
    await expect(conflict).toContainText('Someone else changed this customer');
    await expect(conflict).toBeFocused();
    await expect(page.getByLabel('City')).toHaveValue('Kiruna');
    expect(await axeViolations(page)).toEqual([]);
    await conflict.getByRole('button', { name: 'Replace mine with the current version' }).click();
    await expect(page.getByLabel('City')).toHaveValue('Luleå');
    await expect(page.getByText('This is the current version.')).toBeVisible();
    await page.getByLabel('City').fill('Kiruna');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(page.getByText('Kiruna')).toBeVisible();
  });

  test('a note is written, changed and deleted, and never lost by accident', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/customers`);
    await page.getByRole('link', { name: 'Kafé Måsen i Malmö' }).click();
    const notes = notesOn(page);
    await expect(notes).toHaveCount(3);
    await expect(notes.first()).toContainText('De öppnar ett kafé till');
    await expect(notes.nth(1)).toContainText(/Edited/);
    expect(await axeViolations(page)).toEqual([]);

    // Nothing written: said when it's sent, not before.
    const field = page.getByLabel('New note');
    const add = page.getByRole('button', { name: 'Add note' });
    await expect(field).toHaveAccessibleDescription(/^Customers can ask to read this\./);
    await add.click();
    await expect(field).toBeFocused();
    await expect(field).toHaveAccessibleDescription(/Write something first\.$/);
    expect(await axeViolations(page)).toEqual([]);

    // Too long: nothing is cut, and it says by how much.
    await field.fill('å'.repeat(2050));
    await expect(field).toHaveAccessibleDescription(
      /holds 2,000 characters, and this one has 2,050/,
    );
    await add.click();
    await expect(field).toHaveValue('å'.repeat(2050));
    await expect(notes).toHaveCount(3);
    await field.fill('å'.repeat(1900));
    await expect(page.getByText('1,900 of 2,000 characters')).toBeVisible();

    // Line breaks stay, and an address in it is only text.
    await field.fill('Ring Åsa:\n– måtten\n– https://elsewhere.example/offer');
    await add.click();
    await expect(notes).toHaveCount(4);
    await expect(field).toHaveValue('');
    const mine = notes.first();
    await expect(mine.getByText('Ring Åsa:')).toHaveText(
      'Ring Åsa:\n– måtten\n– https://elsewhere.example/offer',
      { useInnerText: true },
    );
    await expect(mine.getByRole('link')).toHaveCount(0);
    await expect(mine).toContainText(company.owner.name);
    await expect(mine).not.toContainText('Edited');
    await expect(page.getByRole('status').filter({ hasText: 'Note added.' })).toHaveCount(1);

    // Change it. Cancelling keeps the old text, and both give the focus back to the button.
    await editOf(mine).click();
    const change = page.getByLabel('Change the note');
    await expect(change).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await change.fill('Not this');
    await mine.getByRole('button', { name: 'Cancel' }).click();
    await expect(mine).toContainText('– måtten');
    await expect(editOf(mine)).toBeFocused();
    await editOf(mine).click();
    await expect(change).toHaveValue(/måtten/);
    await change.fill('Åsa har fått offerten.');
    await mine.getByRole('button', { name: 'Save' }).click();
    await expect(mine).toContainText('Åsa har fått offerten.');
    await expect(mine).toContainText('Edited');
    await expect(editOf(mine)).toBeFocused();

    // Delete it, after a question.
    await deleteOf(mine).click();
    const question = page.getByText('Delete this note for everyone? That can’t be undone.');
    await expect(question).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await mine.getByRole('button', { name: 'Cancel' }).click();
    await expect(deleteOf(mine)).toBeFocused();
    await deleteOf(mine).click();
    await mine.getByRole('button', { name: 'Delete note' }).click();
    await expect(notes).toHaveCount(3);
    await expect(page.getByRole('heading', { level: 3, name: 'Notes' })).toBeFocused();
    await page.reload();
    await expect(notes).toHaveCount(3);
    await expect(page.getByText('Åsa har fått offerten.')).toHaveCount(0);

    // Leaving with half a note asks first, and leaving with none doesn't.
    await field.fill('Half a');
    await page.getByRole('link', { name: 'Dashboard' }).click();
    const leaving = page.getByRole('dialog', { name: 'Leave without saving?' });
    await expect(leaving).toBeVisible();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(field).toHaveValue('Half a');

    // Archiving: the notes can be read and nothing else, and half a note waits for the restore.
    await page.getByRole('button', { name: 'Archive' }).click();
    await expect(page.getByText('is archived and no longer in the list.')).toBeVisible();
    await expect(notes).toHaveCount(3);
    await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(0);
    await expect(notes.getByRole('button')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect(field).toHaveValue('Half a');
    await field.fill('');
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });

  test('a customer archived by someone else meanwhile keeps what was typed', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/customers`);
    await page.getByRole('link', { name: 'Maja Zetterlund' }).click();
    await expect(page.getByText(/^No notes yet\./)).toBeVisible();
    await page.getByLabel('New note').fill('Vill bli uppringd.');

    const other = await page.context().newPage();
    await other.goto(page.url());
    await other.getByRole('button', { name: 'Archive' }).click();
    await expect(other.getByText('Maja Zetterlund is archived')).toBeVisible();
    await expect(other.getByText('No notes.')).toBeVisible();
    await other.close();

    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('alert')).toContainText('Someone archived this customer');
    await expect(page.getByLabel('New note')).toHaveValue('Vill bli uppringd.');
    await expect(notesOn(page)).toHaveCount(0);
  });

  test('older notes load 20 at a time', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveNotes(company.slug, 'Maja Zetterlund', 45);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/customers`);
    await page.getByRole('link', { name: 'Maja Zetterlund' }).click();
    const notes = notesOn(page);
    await expect(notes).toHaveCount(20);
    // Written by nobody who still has an account.
    await expect(notes.first()).toContainText('A former member');
    await expect(editOf(notes.first())).toHaveCount(0);
    const older = page.getByRole('button', { name: 'Show older notes' });
    await older.click();
    await expect(notes).toHaveCount(40);
    // The keyboard goes on from the first one that's new.
    await expect(notes.nth(20)).toBeFocused();
    await older.click();
    await expect(notes).toHaveCount(45);
    await expect(notes.last()).toContainText('Note 45');
    await expect(older).toHaveCount(0);
  });

  test('an Employee reads the customers, and changes nothing but their own notes', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const person = await freshPerson({ workspace: company.slug, twoFactor: true });
    await signIn(page, baseURL ?? '', person.email, company.slug);
    const home = `/c/${company.slug}/customers`;
    await page.goto(home);
    await expect(page.getByText('Once an Owner or Manager adds customers')).toBeVisible();
    await expect(page.getByRole('main').getByRole('link')).toHaveCount(0);

    await giveCustomers(company.slug);
    await page.reload();
    await listed(page).filter({ hasText: 'Öresund Bygg ApS' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Öresund Bygg ApS' })).toBeVisible();
    await expect(page.getByText('Mette Holm')).toBeVisible();
    await expect(page.getByText('VAT ID')).toHaveCount(0);
    await expect(page.getByText('DK12345678')).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button')).toHaveText(['Add note']);
    await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    const theirs = page.url();

    // Someone else's notes have no buttons; their own have both. The demo's Manager note is the
    // Owner's here, in a company without a Manager.
    await page.goto(home);
    await page.getByRole('link', { name: 'Kafé Måsen i Malmö' }).click();
    const notes = notesOn(page);
    await expect(notes).toHaveCount(3);
    for (const others of [notes.nth(0), notes.nth(1)]) {
      await expect(others).not.toContainText(person.name);
      await expect(others.getByRole('button')).toHaveCount(0);
    }
    await expect(notes.nth(2)).toContainText(person.name);
    await expect(notes.nth(2).getByRole('button')).toHaveCount(2);
    await page.getByLabel('New note').fill('Kund sedan 2019.');
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(notes).toHaveCount(4);
    await expect(notes.first()).toContainText(person.name);
    await expect(notes.first().getByRole('button')).toHaveCount(2);
    await expect(editOf(notes.first())).toBeVisible();
    await expect(deleteOf(notes.first())).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // The Owner can delete it, but not put words in their mouth.
    const cafe = page.url();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(cafe);
    await expect(notes.first()).toContainText('Kund sedan 2019.');
    await expect(editOf(notes.first())).toHaveCount(0);
    await deleteOf(notes.first()).click();
    await notes.first().getByRole('button', { name: 'Delete note' }).click();
    await expect(notes).toHaveCount(3);
    await signIn(page, baseURL ?? '', person.email, company.slug);

    // Typing the form's address gives a reason, not a form.
    for (const address of [`${home}/new`, `${theirs}/edit`]) {
      await page.goto(address);
      await expect(
        page.getByRole('heading', { level: 2, name: 'You can’t change customers' }),
      ).toBeVisible();
      await expect(page.getByRole('textbox')).toHaveCount(0);
    }
    await page.goto(`${theirs}/delete`);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Only an Owner can delete a customer' }),
    ).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });

  test('an Owner exports a customer’s data and deletes them', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveNotes(company.slug, 'Öresund Bygg ApS', 2);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/customers`);
    await page.getByRole('link', { name: 'Öresund Bygg ApS' }).click();

    // Export: a code first, then the ZIP, with the VAT ID in it.
    const more = page.getByRole('button', { name: 'More actions for Öresund Bygg ApS' });
    await more.click();
    await page.getByRole('menuitem', { name: 'Export their data' }).click();
    await page.getByLabel('Code from your authenticator app').fill(e2eCode());
    expect(await axeViolations(page)).toEqual([]);
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Confirm' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(
      new RegExp(`^erp-system-${company.slug}-customer-[0-9a-f]{8}-[0-9-]{10}\\.zip$`),
    );
    const files = unzip(await readFile(await download.path()));
    expect([...files.keys()]).toEqual(
      expect.arrayContaining(['customers/customer.json', 'README.txt', 'manifest.json']),
    );
    expect(files.get('customers/customer.json')?.data.toString('utf8')).toContain('DK12345678');
    await expect(page.getByText('Öresund Bygg ApS’s data was downloaded.')).toBeFocused();

    // Delete: what goes is listed, and the name has to be theirs.
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete permanently' }).click();
    await expect(
      page.getByRole('heading', { level: 2, name: 'Delete Öresund Bygg ApS permanently' }),
    ).toBeVisible();
    const what = page.getByRole('region', { name: 'What happens to their data' });
    await expect(what.getByRole('heading', { level: 4 })).toHaveText(['Deleted']);
    await expect(
      what.getByRole('listitem').filter({ hasText: 'Notes on customers' }),
    ).toBeVisible();
    await expect(
      page.getByText('Öresund Bygg ApS’s details, tags and notes are gone for good afterwards.'),
    ).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    const typed = page.getByLabel('Type the customer’s name to confirm');
    const submit = page.getByRole('button', { name: 'Delete Öresund Bygg ApS' });
    await typed.fill('Öresund');
    await submit.click();
    await expect(typed).toBeFocused();
    await expect(typed).toHaveAccessibleDescription(/That isn’t the customer’s name\./);
    await typed.fill('öresund bygg aps');
    await submit.click();

    await expect(page).toHaveURL(`/c/${company.slug}/customers`);
    await expect(page.getByText('Öresund Bygg ApS was deleted.')).toBeVisible();
    await expect(page.getByText('Customers: 6')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Customers: 6')).toBeVisible();
    await expect(page.getByText('Öresund Bygg ApS was deleted.')).toHaveCount(0);
    // Back is their page, which says they're gone.
    await page.goBack();
    await expect(page.getByRole('heading', { level: 2, name: 'Customer not found' })).toBeVisible();
  });

  test('the pages fit a phone in Arabic, with one card per customer', async ({ page, baseURL }) => {
    // In dark too, where red error text was once too dark to read.
    await withPreferences(page, { language: 'ar', theme: 'dark' });
    await page.setViewportSize({ width: 375, height: 812 });
    const company = await freshCompany({ country: 'DE' });
    await giveCustomers(company.slug);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/customers`);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(listed(page)).toHaveCount(7);
    // Cards: each one's city is under its name, not beside it. Screen readers keep the table.
    const first = page.getByRole('table').getByRole('row').nth(1);
    const name = await first.getByRole('cell').nth(0).boundingBox();
    const city = await first.getByRole('cell').nth(2).boundingBox();
    expect(city?.y ?? 0).toBeGreaterThan(name?.y ?? 0);
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    // Notes: one long word can't widen the page, and a Swedish line still reads left to right.
    await page.getByRole('link', { name: 'Kafé Måsen i Malmö' }).click();
    const notes = page.getByRole('region', { name: 'الملاحظات' }).getByRole('listitem');
    await expect(notes).toHaveCount(3);
    await page.getByLabel('ملاحظة جديدة').fill(`${'https://elsewhere.example/'.repeat(4)}\nمرحبًا`);
    await page.getByRole('button', { name: 'إضافة ملاحظة' }).click();
    await expect(notes).toHaveCount(4);
    expect(await fitsTheScreen(page)).toBe(true);
    await notes
      .first()
      .getByRole('button', { name: /^تعديل/ })
      .click();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await notes.first().getByRole('button', { name: 'إلغاء' }).click();
    await notes.first().getByRole('button', { name: /^حذف/ }).click();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await page.goBack();

    await page.getByRole('link', { name: 'Öresund Bygg ApS' }).click();
    await expect(page.getByText('الدانمرك')).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    await page.getByRole('link', { name: 'تعديل' }).click();
    await page.getByLabel('الاسم').or(page.getByLabel('اسم الشركة')).fill('');
    await page.getByRole('button', { name: 'حفظ' }).click();
    await expect(page.getByText('أدخل اسمًا.')).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    // An Arabic comma adds a tag too.
    const tags = page.getByRole('combobox', { name: 'الوسوم' });
    await tags.pressSequentially('عميل دائم،');
    await expect(page.getByRole('button', { name: 'إزالة الوسم عميل دائم' })).toBeVisible();
    await page.getByRole('link', { name: 'إلغاء' }).click();
    await expect(page.getByRole('dialog', { name: 'المغادرة دون حفظ؟' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });
});
