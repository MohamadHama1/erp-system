// Quotes in a real browser (SPEC-sales §16, §18, T42):
// - an Owner writes a quote, sees what's wrong and what's missing, marks it as sent, answers it for
//   the customer, takes the answer back, and copies and deletes one;
// - characters a PDF can't show are named while they're typed, and stop the quote until they're gone.
//   The PDF of one that was sent can be downloaded, whatever the answer was (T44);
// - the lines are added, moved and removed with the keyboard, and the totals follow;
// - a small business that's exempt from VAT never sees a rate;
// - a Manager is told whom to ask for the company's details, and an Employee finds no such page;
// - the list filters and searches, and the search text never reaches an address;
// - an expired quote asks before it's accepted;
// - nobody's change is overwritten, by the form or by a button on a page that's behind;
// - an accepted quote outlives its customer, and its answer then stays;
// - the pages fit a phone in Arabic, with amounts and the document left to right.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own. The server's rules are tested in src/server/modules/sales/
// and tests/tenancy.db.test.ts, and the amounts in src/shared/sales/.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { plainSpaces } from '../tests/setup/read-pdf.ts';
import {
  e2eCode,
  freshCompany,
  freshPerson,
  giveCustomers,
  giveDetails,
  giveQuotes,
  signIn,
} from './accounts.ts';
import { downloadPdf } from './downloads.ts';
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

const kafe = 'Kafé Måsen i Malmö';

/** One line of the form, by its place. */
const line = (page: Page, place: number) => page.getByRole('group', { name: `Line ${place}` });

/** The quote as the customer sees it. */
const paper = (page: Page) =>
  page.getByRole('region', { name: 'The quote as the customer sees it' });

/** What the lines come to, on the page or in the document. */
const sums = (page: Page) => page.locator('.sale-totals dd');

/** The numbers on the list, top to bottom. */
const listed = (page: Page) => page.getByRole('table').getByRole('link');

const statusTag = (page: Page, status: string) =>
  page.getByRole('main').locator('.staff-tag', { hasText: status });

/** Marks the draft that's open as sent, and answers the question that comes first. */
async function markAsSent(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Mark as sent' }).click();
  await page
    .getByRole('region', { name: 'Mark this quote as sent?' })
    .getByRole('button', { name: 'Mark as sent' })
    .click();
  await expect(page.getByText(/^It’s quote \S+ now\./)).toBeFocused();
}

test.describe('quotes', () => {
  test('an Owner writes a quote, marks it as sent and answers it', async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/quotes`;
    await page.goto(home);
    await expect(page).toHaveTitle('Quotes · ERP System');
    await expect(page.getByRole('heading', { level: 2, name: 'No quotes yet' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // Everything that's wrong shows at once, and the first wrong field has the focus.
    await page.getByRole('link', { name: 'New quote' }).click();
    await expect(page).toHaveTitle('New quote · ERP System');
    const customer = page.getByRole('combobox', { name: 'Customer' });
    const first = line(page, 1);
    await customer.fill('Kafé');
    await customer.press('Escape');
    await first.getByLabel('Quantity').fill('0');
    await first.getByLabel('Unit price').fill('a lot');
    await first.getByLabel('VAT rate').selectOption('exempt');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(customer).toBeFocused();
    await expect(customer).toHaveAccessibleDescription(/Choose a customer from the list/);
    await expect(first.getByLabel('Description')).toHaveAccessibleDescription(
      'Describe what it’s for.',
    );
    await expect(first.getByLabel('Quantity')).toHaveAccessibleDescription(
      /^Enter a number above 0/,
    );
    await expect(first.getByLabel('Unit price')).toHaveAccessibleDescription(
      /^Enter an amount like 1,249\.50/,
    );
    await expect(first.getByLabel('Why there’s no VAT')).toHaveAccessibleDescription(
      /Say why there’s no VAT\./,
    );
    expect(await axeViolations(page)).toEqual([]);

    // Half finished is fine: a draft without a customer is saved, and says what's missing.
    await customer.fill('');
    await first.getByLabel('Description').fill('Round oak table, 70 cm\nOiled twice');
    await first.getByLabel('Quantity').fill('6');
    await first.getByLabel('Unit price').fill('4,250');
    await first.getByLabel('VAT rate').selectOption('standard');
    await expect(sums(page)).toHaveText(['25,500.00', '6,375.00', /31,875\.00/]);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(new RegExp(`${home}/[0-9a-f-]{36}$`));
    await expect(page.getByText('The draft is saved.')).toBeFocused();
    await expect(page.getByRole('heading', { level: 2, name: 'Draft quote' })).toBeVisible();
    const missing = page.getByRole('region', { name: 'Before it can be sent' });
    await expect(missing.getByRole('listitem')).toHaveText([
      'A customer',
      'Street address',
      'Postal code',
      'City',
      'Aktiebolag',
    ]);
    // With something missing, the button leads to what that is, and nothing is sent.
    await page.getByRole('button', { name: 'Mark as sent' }).click();
    await expect(page.getByRole('heading', { name: 'Before it can be sent' })).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await expect(
      missing.getByRole('link', { name: 'Fill in the company details' }),
    ).toHaveAttribute('href', `/c/${company.slug}/settings/company`);

    // Said once: a reload doesn't say it again. The details are filled in now.
    await giveDetails(company.slug);
    await page.reload();
    await expect(missing.getByRole('listitem')).toHaveText(['A customer']);
    await expect(page.getByText('The draft is saved.')).toHaveCount(0);
    await missing.getByRole('link', { name: 'Add them to the quote' }).click();
    await expect(page).toHaveTitle('Edit the quote · ERP System');
    await expect(first.getByLabel('Unit price')).toHaveValue('4250');
    await customer.fill('masen');
    await page.getByRole('option', { name: /Kafé Måsen i Malmö/ }).click();
    await page.getByLabel('Customer’s reference').fill('Uteserveringen');
    await page.getByLabel('Document language').selectOption('Svenska');
    await expect(page.getByText('Nothing is missing')).toBeVisible();
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(missing).toHaveCount(0);

    // The document is in Swedish, on an English page.
    await expect(paper(page).locator('[lang]')).toHaveAttribute('lang', 'sv');
    await expect(paper(page).getByText('Offert', { exact: true })).toBeVisible();
    await expect(paper(page).getByText('Exempelgatan 4', { exact: true })).toBeVisible();
    await expect(paper(page).getByRole('row')).toHaveCount(2);
    await expect(paper(page).getByRole('cell')).toHaveText([
      '6 st',
      '4 250,00',
      '25 %',
      '25 500,00',
    ]);

    // Marking it as sent asks first, and "Not yet" gives the focus back.
    const send = page.getByRole('button', { name: 'Mark as sent' }).first();
    await send.click();
    const question = page.getByRole('heading', { name: 'Mark this quote as sent?' });
    await expect(question).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Not yet' }).click();
    await expect(question).toHaveCount(0);
    await expect(send).toBeFocused();
    await markAsSent(page);
    const number = `O-${new Date().getFullYear()}-0001`;
    await expect(page.getByRole('heading', { level: 2, name: number })).toBeVisible();
    await expect(page).toHaveTitle(`${number} · ERP System`);
    await expect(statusTag(page, 'Sent')).toBeVisible();
    await expect(paper(page).getByText(number)).toBeVisible();
    await expect(page.getByText(`Marked as sent by ${company.owner.name} on`)).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // It's locked: no way to edit it here, and its form says so.
    await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    const its = page.url();
    await page.goto(`${its}/edit`);
    await expect(page.getByText('This quote has been sent, so it can’t change')).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await page.getByRole('link', { name: 'Open the quote' }).click();

    // The customer's answer, and taking it back.
    await page.getByRole('button', { name: 'Mark as accepted' }).click();
    await expect(page.getByText('Marked as accepted.')).toBeFocused();
    await expect(statusTag(page, 'Accepted')).toBeVisible();
    await expect(page.getByText(/^Accepted on /)).toBeVisible();
    await page.getByRole('button', { name: 'Undo the answer' }).click();
    await expect(page.getByText('It’s waiting for an answer again.')).toBeFocused();
    await expect(page.getByText(/^Accepted on /)).toHaveCount(0);
    await page.getByRole('button', { name: 'Mark as rejected' }).click();
    await expect(statusTag(page, 'Rejected')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // A copy is a new draft with the same content.
    await page.getByRole('button', { name: 'Copy to a new draft' }).click();
    await expect(page.getByText('This is a new draft with the same content.')).toBeFocused();
    await expect(page).not.toHaveURL(its);
    await expect(paper(page).getByRole('rowheader')).toContainText('Round oak table, 70 cm');
    // What's said of the copy isn't said of the one it came from.
    await page.goBack();
    await expect(statusTag(page, 'Rejected')).toBeVisible();
    await expect(page.getByText('This is a new draft with the same content.')).toHaveCount(0);
    await page.goForward();
    await expect(statusTag(page, 'Draft')).toBeVisible();

    // Deleting it asks first, and gives the focus back.
    const more = page.getByRole('button', { name: 'More actions for this quote' });
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.getByRole('heading', { name: 'Delete this draft?' })).toBeFocused();
    await page.getByRole('button', { name: 'Keep it' }).click();
    await expect(more).toBeFocused();
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    const copy = page.url();
    await page.getByRole('button', { name: 'Delete draft' }).click();
    await expect(page).toHaveURL(home);
    await expect(page.getByText('The draft was deleted.')).toBeVisible();
    await expect(listed(page)).toHaveText([number]);
    expect(await axeViolations(page)).toEqual([]);
    await page.goto(copy);
    await expect(page.getByRole('heading', { level: 2, name: 'Quote not found' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });

  test('what a PDF can’t show is said while it’s typed, and nothing is sent until it’s gone', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/quotes/new`);
    const description = line(page, 1).getByLabel('Description');
    await page.getByRole('combobox', { name: 'Customer' }).fill('masen');
    await page.getByRole('option', { name: /Kafé Måsen i Malmö/ }).click();
    await line(page, 1).getByLabel('Quantity').fill('1');
    await line(page, 1).getByLabel('Unit price').fill('850');
    await description.fill('Bord, målat');
    await expect(page.getByText('Nothing is missing')).toBeVisible();
    await description.pressSequentially(' 🎨');
    await expect(description).toHaveAccessibleDescription(
      'The PDF can’t show this: 🎨 Write it another way before it goes out.',
    );
    await expect(page.getByText('Characters the PDF can’t show.')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // A draft can be saved with it. The page then says where it is, and doesn't send it.
    await page.getByRole('button', { name: 'Save draft' }).click();
    const its = new RegExp(`/c/${company.slug}/quotes/[0-9a-f-]{36}$`);
    await expect(page).toHaveURL(its);
    const quote = page.url();
    const missing = page.getByRole('region', { name: 'Before it can be sent' });
    await expect(missing.getByRole('listitem')).toHaveText(['Line 1, Description: 🎨']);
    await page.getByRole('button', { name: 'Mark as sent' }).click();
    await expect(page.getByRole('heading', { name: 'Before it can be sent' })).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);

    // The customer's own details are changed on the customer's page.
    await page.getByRole('link', { name: kafe }).click();
    await expect(page.getByRole('heading', { level: 2, name: kafe, exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Edit', exact: true }).click();
    await page.getByLabel('City').fill('Malmö 市');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { level: 2, name: kafe, exact: true })).toBeVisible();
    await page.goto(quote);
    await expect(missing.getByRole('listitem')).toHaveText(['Line 1, Description: 🎨', 'City: 市']);
    await missing.getByRole('link', { name: 'Edit the customer' }).click();
    await page.getByLabel('City').fill('Malmö');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { level: 2, name: kafe, exact: true })).toBeVisible();
    await page.goto(quote);
    await missing.getByRole('link', { name: 'Edit the draft' }).click();
    await description.fill('Bord, målat i kundens färg');
    await expect(description).toHaveAccessibleDescription('');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(missing).toHaveCount(0);
    await markAsSent(page);

    // Once it's out, its PDF can be downloaded, and still can after the answer.
    for (const answer of ['', 'Mark as rejected']) {
      if (answer !== '') {
        await page.getByRole('button', { name: answer }).click();
        await expect(statusTag(page, 'Rejected')).toBeVisible();
      }
      const { name, pdf } = await downloadPdf(page);
      expect(name).toMatch(/^Offert-O-\d{4}-0001\.pdf$/);
      expect(plainSpaces(pdf.text)).toContain('Bord, målat i kundens färg');
    }
  });

  test('lines are added, moved and removed with the keyboard, and the totals follow', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany({ country: 'DE' });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/quotes/new`);
    const write = async (place: number, description: string, price: string) => {
      await line(page, place).getByLabel('Description').fill(description);
      await line(page, place).getByLabel('Unit price').fill(price);
    };
    const descriptions = page.getByLabel('Description');
    const add = page.getByRole('button', { name: 'Add a line' });
    await write(1, 'Boiler', '1000');
    // A new line has the focus where it starts.
    await add.press('Enter');
    await expect(line(page, 2).getByLabel('Description')).toBeFocused();
    await write(2, 'Book', '100');
    await line(page, 2).getByLabel('VAT rate').selectOption('reduced');
    await add.press('Enter');
    await write(3, 'Discount', '-50');
    await expect(sums(page)).toHaveText(['1,050.00', '180.50', '7.00', /1,237\.50/]);
    await expect(page.locator('.sale-totals dt').nth(1)).toHaveText(/^VAT .?19%.? on .?950\.00.?$/);

    // Up: the focus stays on the button while it can go on, and it's said where the line is.
    await page.getByRole('button', { name: 'Move line 3 up' }).press('Enter');
    await expect(page.getByRole('button', { name: 'Move line 2 up' })).toBeFocused();
    await expect(page.getByText('It’s line 2 now.')).toBeAttached();
    await page.keyboard.press('Enter');
    // At the top it can only go down.
    await expect(page.getByRole('button', { name: 'Move line 1 up' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Move line 1 down' })).toBeFocused();
    for (const [index, description] of ['Discount', 'Boiler', 'Book'].entries()) {
      await expect(descriptions.nth(index)).toHaveValue(description);
    }
    await expect(sums(page)).toHaveText(['1,050.00', '180.50', '7.00', /1,237\.50/]);

    // Removing one moves on to the next, and after the last one to the button that adds one.
    await page.getByRole('button', { name: 'Remove line 1' }).press('Enter');
    await expect(line(page, 1).getByLabel('Description')).toBeFocused();
    await expect(line(page, 1).getByLabel('Description')).toHaveValue('Boiler');
    await page.getByRole('button', { name: 'Remove line 2' }).press('Enter');
    await page.getByRole('button', { name: 'Remove line 1' }).press('Enter');
    await expect(add).toBeFocused();
    await expect(sums(page)).toHaveText(['0.00', /0\.00/]);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('a small business that’s exempt sees no VAT, in the form or in the document', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug, { smallBusinessExempt: true });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/quotes/new`);
    await expect(page.getByText(`${company.name} is exempt from VAT`)).toBeVisible();
    await expect(page.getByLabel('VAT rate')).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Customer' }).fill('masen');
    await page.getByRole('option', { name: kafe }).click();
    await page.getByLabel('Description').fill('Bookcase');
    await page.getByLabel('Unit price').fill('28900');
    await page.getByLabel('Document language').selectOption('English');
    await expect(sums(page)).toHaveText([/28,900\.00/]);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(paper(page).getByRole('columnheader')).toHaveText([
      'Description',
      'Quantity',
      'Unit price',
      'Amount',
    ]);
    await markAsSent(page);
    await expect(sums(page)).toHaveText([/28,900\.00/]);
    await expect(paper(page).getByText('incl. VAT')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('a Manager is told whom to ask, and an Employee finds no such page', async ({
    page,
    browser,
    baseURL,
  }) => {
    const company = await freshCompany({ country: 'DE' });
    await giveCustomers(company.slug);
    const asa = await freshPerson({
      workspace: company.slug,
      name: 'Åsa Lind',
      role: 'manager',
      twoFactor: true,
    });
    const noah = await freshPerson({ workspace: company.slug, name: 'Noah Berg', twoFactor: true });
    await signIn(page, baseURL ?? '', asa.email, company.slug);
    await page.goto(`/c/${company.slug}/quotes/new`);
    // The form names what only an Owner can fill in, by its German name.
    await expect(page.getByText(/^The company’s details: .*Rechtsform/)).toBeVisible();
    await page.getByRole('button', { name: 'Save draft' }).click();
    const missing = page.getByRole('region', { name: 'Before it can be sent' });
    await expect(missing.getByText(`An Owner of ${company.name} fills these in`)).toBeVisible();
    await expect(missing.getByRole('listitem').filter({ hasText: 'Rechtsform' })).toBeVisible();
    await expect(missing.getByRole('link')).toHaveText(['Add them to the quote']);
    const its = page.url();

    const theirs = await browser.newContext({ baseURL: baseURL ?? '' });
    const window = await theirs.newPage();
    await signIn(window, baseURL ?? '', noah.email, company.slug);
    for (const address of [`/c/${company.slug}/quotes`, `/c/${company.slug}/quotes/new`, its]) {
      await window.goto(address);
      await expect(
        window.getByRole('heading', { level: 2, name: 'You can’t open this page' }),
      ).toBeVisible();
    }
    await theirs.close();
  });

  test('the list filters and searches, and no address holds what was searched for', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await giveQuotes(company.slug, [
      { reference: 'Seating', customer: kafe, price: 25500, status: 'accepted', daysAgo: 50 },
      {
        reference: 'Workbench',
        customer: 'Omar Haddadi',
        price: 7450,
        status: 'sent',
        daysAgo: 45,
      },
      { reference: 'Bookcase', customer: 'Ingrid Ståhl', price: 28900, status: 'rejected' },
      { reference: 'Benches', customer: kafe, price: 114000, status: 'draft' },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const addresses: string[] = [];
    page.on('request', (request) => addresses.push(request.url()));
    const home = `/c/${company.slug}/quotes`;
    await page.goto(home);
    const rows = page.getByRole('table').getByRole('row');
    await expect(page.getByText('Quotes: 4')).toBeVisible();
    await expect(rows.filter({ hasText: 'Workbench' })).toContainText('Expired');
    await expect(rows.filter({ hasText: 'Workbench' })).toContainText(/9,312\.50/);
    await expect(rows.filter({ hasText: 'Benches' })).toContainText('No number yet');

    // One filter at a time, each in the address, so the back button undoes nothing by surprise.
    await page.getByLabel('Status').selectOption('Expired');
    await expect(page).toHaveURL(`${home}?status=expired`);
    await expect(rows).toHaveCount(2);
    await page.getByLabel('Status').selectOption('Every status');
    await page.getByRole('combobox', { name: 'Customer' }).fill('masen');
    await page.getByRole('option', { name: kafe }).click();
    await expect(page).toHaveURL(/\?customer=[0-9a-f-]{36}$/);
    await expect(rows).toHaveCount(3);
    await expect(page.getByRole('button', { name: `Remove ${kafe}` })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // Opened from the list, a quote goes back to it as it was left.
    const search = page.getByRole('searchbox', { name: 'Search' });
    await search.fill('seat');
    await expect(rows).toHaveCount(2);
    await listed(page).click();
    await page.getByRole('main').getByRole('link', { name: 'Quotes' }).click();
    await expect(page).toHaveURL(/\?customer=[0-9a-f-]{36}$/);
    await expect(search).toHaveValue('seat');
    await expect(rows).toHaveCount(2);
    await search.fill('nothing like it');
    await expect(page.getByRole('heading', { level: 2, name: 'No quotes match' })).toBeVisible();
    await page.getByRole('button', { name: 'Clear the search and filters' }).click();
    await expect(page).toHaveURL(home);
    await expect(rows).toHaveCount(5);
    expect(addresses.filter((address) => /masen|seat|nothing/i.test(address))).toEqual([]);
  });

  test('a long list has pages', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveQuotes(
      company.slug,
      Array.from({ length: 52 }, (_, i) => ({
        reference: `Quote ${i + 1}`,
        customer: kafe,
        price: 100,
        status: 'draft' as const,
      })),
    );
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/quotes`;
    await page.goto(home);
    const pages = page.getByRole('navigation', { name: 'Pages' });
    await expect(pages).toContainText('1–50 of 52');
    await pages.getByRole('button', { name: 'Next' }).click();
    await expect(page).toHaveURL(`${home}?page=2`);
    await expect(listed(page)).toHaveCount(2);
    await expect(page.getByRole('region', { name: 'Quote list' })).toBeFocused();
    await page.goBack();
    await expect(listed(page)).toHaveCount(50);
    // A page past the end is the last one.
    await page.goto(`${home}?page=9`);
    await expect(page).toHaveURL(`${home}?page=2`);
  });

  test('an expired quote asks before it’s accepted', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await giveQuotes(company.slug, [
      { reference: 'Workbench', customer: kafe, price: 7450, status: 'sent', daysAgo: 45 },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/quotes`);
    await listed(page).click();
    await expect(statusTag(page, 'Expired')).toBeVisible();
    const accept = page.getByRole('button', { name: 'Mark as accepted' });
    await accept.click();
    const question = page.getByRole('region', { name: 'Accept it although it has expired?' });
    await expect(question.getByRole('heading')).toBeFocused();
    await expect(question).toContainText(/It was valid until [A-Z][a-z]+ \d+, \d{4}\./);
    expect(await axeViolations(page)).toEqual([]);
    await question.getByRole('button', { name: 'Not yet' }).click();
    await expect(accept).toBeFocused();
    await accept.click();
    await question.getByRole('button', { name: 'Mark as accepted' }).click();
    await expect(page.getByText('Marked as accepted.')).toBeFocused();
    await expect(statusTag(page, 'Accepted')).toBeVisible();
  });

  test('a change someone else made meanwhile is never overwritten', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await giveQuotes(company.slug, [
      { reference: 'Workbench', customer: kafe, price: 7450, status: 'draft' },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/quotes`);
    await listed(page).click();
    await expect(paper(page)).toBeVisible();
    const its = page.url();
    const other = await page.context().newPage();
    await other.goto(`${its}/edit`);
    await other.getByLabel('Unit price').fill('8000');
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('Unit price').fill('7000');
    await other.getByRole('button', { name: 'Save draft' }).click();
    await expect(other.getByText('Saved.')).toBeVisible();

    // The form keeps what was typed, and offers the version that was saved first.
    await page.getByRole('button', { name: 'Save draft' }).click();
    const conflict = page.getByRole('alert');
    await expect(conflict).toContainText('Someone else changed this quote');
    await expect(conflict).toBeFocused();
    await expect(page.getByLabel('Unit price')).toHaveValue('7000');
    expect(await axeViolations(page)).toEqual([]);
    await conflict.getByRole('button', { name: 'Replace mine with the current version' }).click();
    await expect(page.getByLabel('Unit price')).toHaveValue('8000');
    await expect(page.getByText('This is the current version.')).toBeVisible();

    // Leaving with unsaved changes asks first, and saving doesn't.
    await page.getByLabel('Unit price').fill('7000');
    await page.getByRole('link', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog', { name: 'Leave without saving?' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();

    // The other page still shows 8,000. Marking that as sent sends nothing, and shows 7,000.
    await other.getByRole('button', { name: 'Mark as sent' }).click();
    await other
      .getByRole('region', { name: 'Mark this quote as sent?' })
      .getByRole('button', { name: 'Mark as sent' })
      .click();
    const behind = other.getByRole('alert');
    await expect(behind).toContainText('Something in this quote changed in the meantime.');
    await expect(behind).toBeFocused();
    await expect(paper(other).locator('.document-net')).toHaveText('7,000.00');
    await expect(statusTag(other, 'Draft')).toBeVisible();
    await markAsSent(other);

    // And a form that was open when it was sent says so.
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page.getByText('This quote has been sent, so it can’t change')).toBeVisible();
  });

  test('an accepted quote outlives its customer, and its answer then stays', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await giveQuotes(company.slug, [
      { reference: 'Seating', customer: kafe, price: 25500, status: 'accepted' },
      { reference: 'Workbench', customer: kafe, price: 7450, status: 'draft' },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/quotes?status=accepted`);
    await listed(page).click();
    await expect(page.getByRole('button', { name: 'Undo the answer' })).toBeVisible();
    const its = page.url();
    await page.getByRole('main').getByRole('link', { name: kafe }).click();
    await page.getByRole('button', { name: `More actions for ${kafe}` }).click();
    await page.getByRole('menuitem', { name: 'Delete permanently' }).click();
    const code = page.getByLabel('Code from your authenticator app');
    await page.getByLabel('Type the customer’s name to confirm').fill(kafe);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: `Delete ${kafe}` }).click();
    // The deletion needs a fresh code when the sign-in is older than ten minutes.
    const deleted = page.getByText(`${kafe} was deleted.`);
    await expect(deleted.or(code)).toBeVisible();
    if (await code.isVisible()) {
      await code.fill(e2eCode());
      await page.getByRole('button', { name: 'Confirm' }).click();
    }
    await expect(deleted).toBeVisible();

    await page.goto(its);
    await expect(paper(page).getByText(kafe)).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: kafe })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Undo the answer' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copy to a new draft' })).toBeVisible();
    await page.goto(`/c/${company.slug}/quotes`);
    await expect(listed(page)).toHaveCount(1);
  });

  test('the pages fit a phone in Arabic, with the document left to right', async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await withPreferences(page, { language: 'ar', theme: 'dark' });
    await page.setViewportSize({ width: 375, height: 812 });
    const company = await freshCompany({ country: 'DE' });
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/quotes`;
    const fits = async () => {
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
    };
    await page.goto(home);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { name: 'لا توجد عروض أسعار بعد' })).toBeVisible();
    await fits();

    await page.getByRole('link', { name: 'عرض سعر جديد' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'عرض سعر جديد' })).toBeVisible();
    await page.getByRole('combobox', { name: 'العميل' }).fill('Kafé');
    await page.getByRole('option', { name: kafe }).click();
    // One long word can't widen the page.
    await page.getByLabel('الوصف').fill(`Klimaanlage-${'Donaudampfschifffahrt'.repeat(3)}`);
    // Typed with Arabic digits.
    await page.getByLabel('سعر الوحدة').fill('١٢٥٠');
    await page.getByRole('button', { name: 'إضافة بند' }).click();
    const second = page.getByRole('group', { name: 'البند 2' });
    // The PDF's fonts have no Arabic letters, and the form says so where they're typed (T44).
    await second.getByLabel('الوصف').fill('خصم');
    await expect(second.getByLabel('الوصف')).toHaveAccessibleDescription(
      /^لا يستطيع ملف PDF عرض هذا: خ ص م /,
    );
    await second.getByLabel('سعر الوحدة').fill('-250');
    await second.getByLabel('نسبة الضريبة').selectOption('reduced');
    await expect(sums(page).nth(0)).toHaveText('1,000.00');
    // An amount in a sentence stays in one piece, with its minus in front.
    const discount = page.locator('.sale-totals dt').filter({ hasText: '250' }).last();
    await expect(discount).toHaveText(/\u2066\u200e?-250\.00\u2069$/);
    await fits();
    await second.getByLabel('نسبة الضريبة').selectOption('standard');
    await second.getByLabel('الوصف').fill('Rabatt');
    await page.getByRole('button', { name: 'حفظ المسودة' }).click();

    const document = page.getByRole('region', { name: 'عرض السعر كما يراه العميل' });
    await expect(document.locator('[lang="de"]')).toHaveAttribute('dir', 'ltr');
    await expect(document.getByText('Angebot', { exact: true })).toBeVisible();
    await fits();
    await page.getByRole('button', { name: 'وضع علامة «مُرسَل»' }).click();
    await fits();
    await page
      .getByRole('region', { name: 'هل تريد وضع علامة «مُرسَل» على عرض السعر؟' })
      .getByRole('button', { name: 'وضع علامة «مُرسَل»' })
      .click();
    await expect(page.getByRole('heading', { level: 2, name: /^AN-\d{4}-0001$/ })).toBeVisible();
    await fits();

    // Cards: the customer is under the number, not beside it. Screen readers keep the table.
    await page.goto(home);
    const row = page.getByRole('table').getByRole('row').nth(1);
    const number = await row.getByRole('cell').nth(0).boundingBox();
    const customer = await row.getByRole('cell').nth(1).boundingBox();
    expect(customer?.y ?? 0).toBeGreaterThan(number?.y ?? 0);
    await fits();
  });
});
