// Invoices in a real browser (SPEC-sales §5, §7, §10, §16, §18, T43):
// - an accepted quote becomes an invoice, which is filled in, checked, issued and locked, and the
//   quote then leads to it. Its PDF is downloaded and read (T44);
// - a PDF that was changed or is missing isn't handed over, and the page says so;
// - what's missing leads to the page that fills it in: the invoice, the customer or the company;
// - a buyer in another country has to be confirmed before anything is issued;
// - a German business is told about e-invoices, and a small business about its limit;
// - nothing is issued when the page that asks is behind;
// - the list filters by status, with what's overdue;
// - a Manager issues invoices too, and an Employee finds no such page;
// - the pages fit a phone in Arabic, with the document left to right.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// What the two pages share with quotes (the lines, the search, somebody else's change) is tested in
// quotes.spec.ts, and the server's rules in src/server/modules/sales/ and tests/tenancy.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { todayAt } from '../src/server/modules/company/today.ts';
import { addDays } from '../src/shared/days.ts';
import { plainSpaces } from '../tests/setup/read-pdf.ts';
import {
  e2eOtherWorkspace,
  freshCompany,
  freshPerson,
  giveCustomers,
  giveDetails,
  giveInvoices,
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

/** The invoice as the customer sees it. */
const paper = (page: Page) =>
  page.getByRole('region', { name: 'The invoice as the customer sees it' });

/** The list's links, which are the numbers, top to bottom. */
const listed = (page: Page) => page.getByRole('table').getByRole('link');

const rowOf = (page: Page, text: string) =>
  page.getByRole('table').getByRole('row').filter({ hasText: text });

const statusTag = (page: Page, status: string) =>
  page.getByRole('main').locator('.staff-tag', { hasText: status });

const issueButton = (page: Page) => page.getByRole('button', { name: 'Issue the invoice' });

/** Opens the draft with this reference from the list, and its last look before it's issued. */
async function openReview(page: Page, home: string, reference: string): Promise<void> {
  await page.goto(home);
  await rowOf(page, reference).getByRole('link').click();
  await page.getByRole('link', { name: 'Check and issue' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Check and issue' })).toBeVisible();
}

test.describe('invoices', () => {
  test('an accepted quote becomes an invoice, which is checked, issued and locked', async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await giveQuotes(company.slug, [
      { reference: 'Seating', customer: kafe, price: 25500, status: 'accepted' },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/invoices`;
    await page.goto(home);
    await expect(page).toHaveTitle('Invoices · ERP System');
    await expect(page.getByRole('heading', { level: 2, name: 'No invoices yet' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // The quote's lines come along. The day it was done can't, so that's what's missing.
    await page.goto(`/c/${company.slug}/quotes`);
    await listed(page).click();
    const quote = page.url();
    const quoteNumber = `O-${todayAt('SE', new Date()).slice(0, 4)}-0001`;
    await page.getByRole('button', { name: 'Create invoice' }).click();
    await expect(page).toHaveURL(new RegExp(`${home}/[0-9a-f-]{36}$`));
    await expect(page.getByText('This draft has everything from the quote.')).toBeFocused();
    await expect(page.getByRole('heading', { level: 2, name: 'Draft invoice' })).toBeVisible();
    await expect(page.getByRole('link', { name: quoteNumber })).toBeVisible();
    await expect(paper(page).getByRole('rowheader')).toHaveText('Seating');
    const missing = page.getByRole('region', { name: 'Before it can be issued' });
    await expect(missing.getByRole('listitem')).toHaveText(['When it was delivered or done']);
    expect(await axeViolations(page)).toEqual([]);

    // Until it's filled in there's nothing to issue, and the page says where it's filled in.
    await page.getByRole('link', { name: 'Check and issue' }).click();
    await expect(page).toHaveTitle('Check and issue · ERP System');
    await expect(missing.getByRole('listitem')).toHaveCount(1);
    await expect(issueButton(page)).toHaveCount(0);
    await missing.getByRole('link', { name: 'Add them to the invoice' }).click();
    await expect(page).toHaveTitle('Edit the invoice · ERP System');
    const from = page.getByLabel('Delivered or done from');
    const to = page.getByLabel('To', { exact: true });
    const today = todayAt('SE', new Date());
    // One day unless it's changed, and never backwards.
    await from.fill(today);
    await expect(to).toHaveValue(today);
    await expect(page.getByText('Nothing is missing here')).toBeVisible();
    await to.fill(addDays(today, -1));
    await page.getByLabel('Days to pay').fill('365');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(to).toBeFocused();
    await expect(to).toHaveAccessibleDescription(/The last day can’t be before the first\./);
    await expect(page.getByLabel('Days to pay')).toHaveAccessibleDescription(
      /Enter a whole number of days, from 0 to \d+\./,
    );
    expect(await axeViolations(page)).toEqual([]);
    await from.fill(addDays(today, -4));
    await to.fill(today);
    await page.getByLabel('Days to pay').fill('14');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(missing).toHaveCount(0);

    // The last look: who pays what, by when and to which account.
    await page.getByRole('link', { name: 'Check and issue' }).click();
    const summary = page.getByRole('region', { name: 'What goes out' });
    await expect(summary).toContainText(kafe);
    await expect(summary).toContainText(/31,875\.00/);
    await expect(summary).toContainText('(14 days)');
    await expect(summary).toContainText('Bankgiro 991-2346');
    await expect(paper(page)).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await issueButton(page).click();

    // It has its number, the same one the customer refers to when they pay.
    const number = `F-${today.slice(0, 4)}-0001`;
    await expect(page.getByText(`It’s invoice ${number} now.`)).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`${home}/[0-9a-f-]{36}$`));
    await expect(page).toHaveTitle(`${number} · ERP System`);
    await expect(statusTag(page, 'Open')).toBeVisible();
    await expect(paper(page).getByText(number, { exact: true })).toHaveCount(2);
    await expect(paper(page).getByText('Registered office: Stockholm')).toBeVisible();
    await expect(page.getByText(`Issued by ${company.owner.name} on`)).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // Its PDF is the same invoice (T44), in its own language.
    const { name, pdf } = await downloadPdf(page);
    expect(name).toBe(`Invoice-${number}.pdf`);
    expect(pdf.title).toBe(`Invoice ${number}`);
    for (const word of [number, kafe, 'Seating', 'SEK 31,875.00', '991-2346']) {
      expect(plainSpaces(pdf.text)).toContain(word);
    }

    // Locked: nothing edits it, deletes it or issues it again.
    const its = page.url();
    await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    const more = page.getByRole('button', { name: 'More actions for this invoice' });
    await more.click();
    await expect(page.getByRole('menuitem')).toHaveText(['Copy to a new draft', 'Cancel invoice']);
    await page.keyboard.press('Escape');
    await page.goto(`${its}/edit`);
    await expect(page.getByText('This invoice has been issued, so it can’t change')).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await page.goto(`${its}/issue`);
    await expect(page.getByRole('heading', { name: 'It has been issued' })).toBeVisible();
    await expect(issueButton(page)).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);

    // Its quote leads to it, and its answer stays.
    await page.goto(quote);
    await expect(page.getByRole('button', { name: 'Undo the answer' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create invoice' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Open the invoice' }).click();
    await expect(page).toHaveURL(its);

    // A copy starts the next one, without the days. Deleting that leaves the issued one alone.
    await more.click();
    await page.getByRole('menuitem', { name: 'Copy to a new draft' }).click();
    await expect(page.getByText('This is a new draft with the same content.')).toBeFocused();
    await expect(missing.getByRole('listitem')).toHaveText(['When it was delivered or done']);
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.getByRole('heading', { name: 'Delete this draft?' })).toBeFocused();
    await page.getByRole('button', { name: 'Delete draft' }).click();
    await expect(page).toHaveURL(home);
    await expect(page.getByText('The draft was deleted.')).toBeVisible();
    await expect(listed(page)).toHaveText([number]);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('what’s missing leads to the customer or the company, and an Employee finds no such page', async ({
    page,
    browser,
    baseURL,
  }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveInvoices(company.slug, [
      { reference: 'Workbench', customer: 'Omar Haddadi', price: 7450, status: 'draft' },
    ]);
    const asa = await freshPerson({
      workspace: company.slug,
      name: 'Åsa Lind',
      role: 'manager',
      twoFactor: true,
    });
    const noah = await freshPerson({ workspace: company.slug, name: 'Noah Berg', twoFactor: true });

    // A Manager writes invoices too. The company's details are for an Owner to fill in.
    await signIn(page, baseURL ?? '', asa.email, company.slug);
    await page.goto(`/c/${company.slug}/invoices`);
    await listed(page).click();
    const its = page.url();
    const missing = page.getByRole('region', { name: 'Before it can be issued' });
    await expect(missing.getByText(`An Owner of ${company.name} fills these in`)).toBeVisible();
    await expect(missing.getByRole('listitem').filter({ hasText: 'Aktiebolag' })).toBeVisible();
    await expect(missing.getByRole('link', { name: 'Fill in the company details' })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    await giveDetails(company.slug);
    await page.reload();
    await expect(missing.getByRole('listitem')).toHaveText([
      'The customer’s street address',
      'The customer’s postal code',
    ]);
    await missing.getByRole('link', { name: 'Fill in the customer’s address' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Edit Omar Haddadi' })).toBeVisible();
    await page.getByLabel('Street address').fill('Exempelgatan 9');
    await page.getByLabel('Postal code').fill('411 05');
    await page.getByRole('button', { name: 'Save' }).click();
    // The form's heading has the name in it too, and leaving before the save is done would cancel it.
    await expect(
      page.getByRole('heading', { level: 2, name: 'Omar Haddadi', exact: true }),
    ).toBeVisible();
    await page.goto(`${its}/issue`);
    await issueButton(page).click();
    await expect(page.getByText(/^It’s invoice F-\d{4}-0001 now\./)).toBeFocused();
    await expect(page.getByText('Issued by Åsa Lind on')).toBeVisible();

    const theirs = await browser.newContext({ baseURL: baseURL ?? '' });
    const window = await theirs.newPage();
    await signIn(window, baseURL ?? '', noah.email, company.slug);
    const home = `/c/${company.slug}/invoices`;
    for (const address of [home, `${home}/new`, its, `${its}/issue`]) {
      await window.goto(address);
      await expect(
        window.getByRole('heading', { level: 2, name: 'You can’t open this page' }),
      ).toBeVisible();
    }
    await theirs.close();
  });

  test('a buyer in another country is confirmed first, and a German business is told about e-invoices', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany({ country: 'DE' });
    await giveCustomers(company.slug, 0, e2eOtherWorkspace.slug);
    await giveDetails(company.slug);
    const abroad = 'Gasthof Zum Steinbock';
    await giveInvoices(company.slug, [
      { reference: 'Heizung', customer: abroad, price: 4800, status: 'draft' },
      { reference: 'Wartung', customer: 'Bäckerei Körnle', price: 1200, status: 'draft' },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/invoices`;
    await openReview(page, home, 'Heizung');

    const notice = page.getByRole('region', { name: 'The buyer is in another country' });
    await expect(notice).toContainText(`${abroad}\u2069 is in Austria.`);
    const tick = notice.getByRole('checkbox', { name: 'Germany’s VAT is right for this sale' });
    await issueButton(page).click();
    await expect(tick).toBeFocused();
    await expect(tick).toHaveAccessibleDescription(/Confirm this first, then issue the invoice\./);
    expect(await axeViolations(page)).toEqual([]);
    await tick.check();
    await issueButton(page).click();
    await expect(page.getByText(/^It’s invoice RE-\d{4}-0001 now\./)).toBeFocused();
    await expect(
      page.getByText('It charges the company’s own VAT to a buyer in another country.'),
    ).toBeVisible();

    // The law's dates decide whether a PDF is still enough, or has to be confirmed (§ 27 UStG).
    await openReview(page, home, 'Wartung');
    const eInvoice = page.getByRole('region', { name: 'German businesses need e-invoices' });
    await expect(eInvoice).toContainText('This app makes PDFs. For a sale like this,');
    await expect(notice).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    const anyway = eInvoice.getByRole('checkbox', { name: 'Issue it as a PDF anyway' });
    if (todayAt('DE', new Date()) <= '2026-12-31') {
      await expect(eInvoice).toContainText('a PDF is enough until December 31, 2026');
      await expect(anyway).toHaveCount(0);
    } else {
      await anyway.check();
    }
    await issueButton(page).click();
    await expect(page.getByText(/^It’s invoice RE-\d{4}-0002 now\./)).toBeFocused();
  });

  test('a small business is told when it goes over its limit', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug, { smallBusinessExempt: true });
    await giveInvoices(company.slug, [
      { reference: 'Kitchen', customer: kafe, price: 100000, status: 'issued' },
      { reference: 'Bookcase', customer: kafe, price: 28900, status: 'draft' },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await openReview(page, `/c/${company.slug}/invoices`, 'Bookcase');
    const warning = page.getByRole('region', { name: 'Over the small-business limit' });
    await expect(warning).toContainText(/come to .*128,900\.00.*ends at .*120,000\.00/);
    expect(await axeViolations(page)).toEqual([]);
    // It's a warning: only the company knows its other income, so it decides.
    await issueButton(page).click();
    await expect(page.getByText(/^It’s invoice F-\d{4}-0002 now\./)).toBeFocused();
    await expect(paper(page).getByRole('columnheader', { name: 'VAT' })).toHaveCount(0);
    await expect(paper(page).locator('.document-note', { hasText: 'VAT' })).toBeVisible();
  });

  test('nothing is issued when the page that asks is behind', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await giveInvoices(company.slug, [
      { reference: 'Workbench', customer: kafe, price: 7000, status: 'draft' },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await openReview(page, `/c/${company.slug}/invoices`, 'Workbench');
    const summary = page.getByRole('region', { name: 'What goes out' });
    await expect(summary).toContainText(/8,750\.00/);

    const other = await page.context().newPage();
    await other.goto(page.url().replace('/issue', '/edit'));
    await other.getByLabel('Unit price').fill('8000');
    await other.getByRole('button', { name: 'Save draft' }).click();
    await expect(other.getByText('Saved.')).toBeVisible();

    await issueButton(page).click();
    const behind = page.getByRole('alert');
    await expect(behind).toContainText('Something changed since you opened this page.');
    await expect(behind).toBeFocused();
    await expect(summary).toContainText(/10,000\.00/);
    expect(await axeViolations(page)).toEqual([]);
    await other.reload();
    await expect(statusTag(other, 'Draft')).toBeVisible();

    // Issued on the other page meanwhile: it isn't issued twice, and this page says so.
    await other.getByRole('link', { name: 'Check and issue' }).click();
    await issueButton(other).click();
    await expect(other.getByText(/^It’s invoice F-\d{4}-0001 now\./)).toBeVisible();
    await issueButton(page).click();
    await expect(page.getByRole('heading', { name: 'It has been issued' })).toBeVisible();
    await page.getByRole('link', { name: 'Open the invoice' }).click();
    await expect(page.getByRole('heading', { level: 2, name: /^F-\d{4}-0001$/ })).toBeVisible();
  });

  test('a PDF that isn’t the one that was made is refused, and the page says so', async ({
    page,
    baseURL,
    browserErrors,
  }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await giveInvoices(company.slug, [
      { reference: 'Workbench', customer: kafe, price: 7450, status: 'draft' },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await openReview(page, `/c/${company.slug}/invoices`, 'Workbench');
    await issueButton(page).click();
    await expect(page.getByText(/^It’s invoice F-\d{4}-0001 now\./)).toBeFocused();

    // The server's own checks are tested in pdfs.db.test.ts, with files that were changed.
    await page.route('**/invoices/*/pdf', (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: 'PDF_DAMAGED', message: 'x', requestId: 'r' } },
      }),
    );
    const button = page.getByRole('button', { name: 'Download PDF' });
    await button.click();
    await expect(
      page.getByText('The PDF can’t be downloaded: its file was changed or is missing.'),
    ).toBeFocused();
    await expect(button).toBeEnabled();
    expect(await axeViolations(page)).toEqual([]);
    // The browser itself logs the 500. That's the only error.
    expect(browserErrors.splice(0)).toEqual([expect.stringContaining('status of 500')]);

    // A download manager took the file over: the page saves no empty file of its own.
    const saved: string[] = [];
    page.on('download', (download) => saved.push(download.suggestedFilename()));
    await page.route('**/invoices/*/pdf', (route) => route.fulfill({ status: 204 }));
    const answered = page.waitForResponse('**/invoices/*/pdf');
    await button.click();
    await answered;
    await expect(button).toBeEnabled();
    await expect(page.getByText('The PDF can’t be downloaded')).toHaveCount(0);
    expect(saved).toEqual([]);
  });

  test('the list shows what’s open and what’s overdue', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await giveInvoices(company.slug, [
      { reference: 'Seating', customer: kafe, price: 25500, status: 'issued', daysAgo: 50 },
      { reference: 'Bookcase', customer: 'Ingrid Ståhl', price: 28900, status: 'issued' },
      { reference: 'Benches', customer: kafe, price: 114000, status: 'draft' },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/invoices`;
    await page.goto(home);
    await expect(page.getByText('Invoices: 3')).toBeVisible();
    await expect(rowOf(page, 'Seating')).toContainText('Overdue');
    await expect(rowOf(page, 'Seating')).toContainText(/Due [A-Z][a-z]{2} \d+, \d{4}/);
    await expect(rowOf(page, 'Bookcase')).toContainText('Open');
    await expect(rowOf(page, 'Benches')).toContainText('No number yet');
    expect(await axeViolations(page)).toEqual([]);

    await page.getByLabel('Status').selectOption('Overdue');
    await expect(page).toHaveURL(`${home}?status=overdue`);
    await expect(listed(page)).toHaveCount(1);
    await expect(rowOf(page, 'Seating')).toBeVisible();
    await page.getByLabel('Status').selectOption('Open');
    await expect(rowOf(page, 'Bookcase')).toBeVisible();
    await expect(listed(page)).toHaveCount(1);
    // Opened from the list, an invoice goes back to it as it was left.
    await listed(page).click();
    await page.getByRole('main').getByRole('link', { name: 'Invoices' }).click();
    await expect(page).toHaveURL(`${home}?status=open`);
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
    const home = `/c/${company.slug}/invoices`;
    const fits = async () => {
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
    };
    await page.goto(home);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.getByRole('link', { name: 'فاتورة جديدة' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'فاتورة جديدة' })).toBeVisible();
    await page.getByRole('combobox', { name: 'العميل' }).fill('Kafé');
    await page.getByRole('option', { name: kafe }).click();
    await page.getByLabel('سُلّم أو نُفّذ من').fill(todayAt('DE', new Date()));
    // One long word can't widen the page, and neither can the largest amounts.
    await page.getByLabel('الوصف').fill(`Klimaanlage-${'Donaudampfschifffahrt'.repeat(3)}`);
    await page.getByLabel('سعر الوحدة').fill('1234567.89');
    await fits();
    await page.getByRole('button', { name: 'حفظ المسودة' }).click();
    const document = page.getByRole('region', { name: 'الفاتورة كما يراها العميل' });
    await expect(document.locator('[lang="de"]')).toHaveAttribute('dir', 'ltr');
    await expect(document.getByText('Rechnung', { exact: true })).toBeVisible();
    await fits();

    // A Swedish buyer of a German company: confirmed here too.
    await page.getByRole('link', { name: 'المراجعة والإصدار' }).click();
    await expect(page.getByRole('region', { name: 'ما سيصدر' })).toContainText(/1,469,135\.79/);
    await fits();
    await page.getByRole('checkbox', { name: 'ضريبة ألمانيا صحيحة لهذا البيع' }).check();
    await page.getByRole('button', { name: 'إصدار الفاتورة' }).click();
    await expect(page.getByRole('heading', { level: 2, name: /^RE-\d{4}-0001$/ })).toBeVisible();
    await fits();
    await page.goto(home);
    await expect(page.getByRole('table')).toBeVisible();
    await fits();
  });
});
