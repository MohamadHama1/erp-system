// Payments and cancellation invoices in a real browser (SPEC-sales §6, §16, §18, T45):
// - the whole way of a sale, for a Swedish and a German company: a quote is accepted, becomes an
//   invoice, is issued, downloaded, paid and cancelled, and the money goes back;
// - the day of a payment is checked, and a payment can be undone;
// - a page that's behind changes nothing, and shows how the invoice looks now;
// - an overdue invoice is in the bell the morning after, and leads to it;
// - a Manager enters payments, and finds no way to cancel;
// - the pages fit a phone in Arabic.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// The server's rules are tested in src/server/modules/sales/payments.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { todayAt } from '../src/server/modules/company/today.ts';
import { addDays } from '../src/shared/days.ts';
import { plainSpaces } from '../tests/setup/read-pdf.ts';
import {
  e2eCode,
  freshCompany,
  freshPerson,
  giveCustomers,
  giveDetails,
  giveInvoices,
  giveQuotes,
  signIn,
  tellOfOverdueInvoices,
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

const statusTag = (page: Page, status: string) =>
  page.getByRole('main').locator('.staff-tag').getByText(status, { exact: true });

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 2, name });

const more = (page: Page) => page.getByRole('button', { name: 'More actions for this invoice' });

/** Opens the document with this reference, or of this customer, from the list. */
async function open(page: Page, home: string, text: string): Promise<void> {
  await page.goto(home);
  await page.getByRole('row').filter({ hasText: text }).getByRole('link').click();
}

const sales = [
  {
    country: 'SE',
    prefix: 'F',
    // The document's own words are in the customer's language, which is English here.
    amount: 'SEK 31,875.00',
    owed: '\u2066SEK 31,875.00\u2069 has to go back to them.',
  },
  {
    country: 'DE',
    prefix: 'RE',
    amount: '€30,345.00',
    owed: '\u2066€30,345.00\u2069 has to go back to them.',
  },
] as const;

test.describe('payments and cancellations', () => {
  for (const { country, prefix, amount, owed } of sales) {
    test(`a sale goes all the way to paid, cancelled and repaid (${country})`, async ({
      page,
      baseURL,
    }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      const company = await freshCompany({ country });
      await giveCustomers(company.slug);
      await giveDetails(company.slug);
      await giveQuotes(company.slug, [
        { reference: 'Seating', customer: kafe, price: 25500, status: 'sent' },
      ]);
      await signIn(page, baseURL ?? '', company.owner.email, company.slug);
      const home = `/c/${company.slug}/invoices`;
      const today = todayAt(country, new Date());
      const number = (n: number) => `${prefix}-${today.slice(0, 4)}-000${n}`;

      // The quote is accepted and becomes an invoice, which is issued.
      await open(page, `/c/${company.slug}/quotes`, 'Seating');
      const quote = page.url();
      await page.getByRole('button', { name: 'Mark as accepted' }).click();
      await page.getByRole('button', { name: 'Create invoice' }).click();
      await expect(heading(page, 'Draft invoice')).toBeVisible();
      await page.getByRole('link', { name: 'Edit', exact: true }).click();
      await page.getByLabel('Delivered or done from').fill(addDays(today, -4));
      await page.getByLabel('To', { exact: true }).fill(today);
      await page.getByRole('button', { name: 'Save draft' }).click();
      await expect(page.getByText('Saved.')).toBeVisible();
      await page.getByRole('link', { name: 'Check and issue' }).click();
      // The customer is Swedish, so a German company confirms its own VAT.
      const confirm = page.getByRole('checkbox');
      if (country === 'DE') await confirm.check();
      await page.getByRole('button', { name: 'Issue the invoice' }).click();
      await expect(heading(page, number(1))).toBeVisible();
      await expect(statusTag(page, 'Open')).toBeVisible();
      const invoice = page.url();
      const first = await downloadPdf(page);
      for (const words of [amount, 'Due date']) {
        expect(plainSpaces(first.pdf.text)).toContain(words);
      }

      // The money arrives. A day before the delivery can't be right.
      const pay = page.getByRole('button', { name: 'Mark as paid' });
      await pay.click();
      const question = page.getByRole('region', { name: 'When did the money arrive?' });
      await expect(question.getByRole('heading')).toBeFocused();
      const day = question.getByLabel('Date of payment');
      await expect(day).toHaveValue(today);
      await day.fill(addDays(today, -5));
      await question.getByRole('button', { name: 'Mark as paid' }).click();
      await expect(day).toBeFocused();
      await expect(day).toHaveAccessibleDescription(/^Enter a date from .+ to .+\.$/);
      expect(await axeViolations(page)).toEqual([]);
      // Nothing is entered unless it's sent, and the focus goes back to where it was.
      await question.getByRole('button', { name: 'Not yet' }).click();
      await expect(question).toHaveCount(0);
      await expect(pay).toBeFocused();
      await pay.click();
      await day.fill(addDays(today, -1));
      await question.getByRole('button', { name: 'Mark as paid' }).click();
      await expect(page.getByText('It’s marked as paid.')).toBeFocused();
      await expect(statusTag(page, 'Paid')).toBeVisible();
      await expect(page.getByText(/^Paid on /)).toBeVisible();
      await expect(page.getByText(`Payment entered by ${company.owner.name}`)).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);

      // Entered by mistake: it's taken back, and entered again.
      await more(page).click();
      await page.getByRole('menuitem', { name: 'Undo payment' }).click();
      await expect(page.getByText('The payment is undone.')).toBeFocused();
      await expect(statusTag(page, 'Open')).toBeVisible();
      await expect(page.getByText(/^Paid on /)).toHaveCount(0);
      await pay.click();
      await question.getByRole('button', { name: 'Mark as paid' }).click();
      await expect(statusTag(page, 'Paid')).toBeVisible();

      // Cancelling asks first, and can be left alone.
      await more(page).click();
      await page.getByRole('menuitem', { name: 'Cancel invoice' }).click();
      const cancelling = page.getByRole('region', { name: `Cancel invoice ${number(1)}?` });
      await expect(cancelling.getByRole('heading', { level: 3 })).toBeFocused();
      await expect(cancelling).toContainText('The cancellation shows “To repay”');
      expect(await axeViolations(page)).toEqual([]);
      await cancelling.getByRole('button', { name: 'Keep it' }).click();
      await expect(cancelling).toHaveCount(0);
      await expect(more(page)).toBeFocused();
      await expect(statusTag(page, 'Paid')).toBeVisible();

      // Then it asks for a code, and makes the cancellation invoice, with a number of its own.
      await more(page).click();
      await page.getByRole('menuitem', { name: 'Cancel invoice' }).click();
      await cancelling.getByRole('button', { name: 'Cancel the invoice' }).click();
      const code = cancelling.getByLabel('Code from your authenticator app');
      await expect(code).toBeFocused();
      expect(await axeViolations(page)).toEqual([]);
      await code.fill(e2eCode());
      await cancelling.getByRole('button', { name: 'Confirm' }).click();
      await expect(page.getByText(`Invoice ${number(1)} is cancelled,`)).toBeFocused();
      await expect(heading(page, number(2))).toBeVisible();
      await expect(statusTag(page, 'To repay')).toBeVisible();
      await expect(page.getByText(owed)).toBeVisible();
      const paper = page.getByRole('region', {
        name: 'The cancellation invoice as the customer sees it',
      });
      await expect(paper.getByText('Cancellation invoice', { exact: true })).toBeVisible();
      await expect(paper).toContainText(number(1));
      await expect(more(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Copy to a new draft' })).toHaveCount(0);
      expect(await axeViolations(page)).toEqual([]);
      const cancellation = page.url();
      const { name, pdf } = await downloadPdf(page);
      expect(name).toBe(`Cancellation-invoice-${number(2)}.pdf`);
      const says = plainSpaces(pdf.text);
      expect(says).toContain(number(1));
      expect(says).toContain(`-${amount}`);
      // Nobody is asked to pay it.
      expect(says).not.toMatch(/Due date|Bankgiro|IBAN/);

      // The money goes back.
      await page.getByRole('button', { name: 'Mark as repaid' }).click();
      const repaying = page.getByRole('region', { name: 'When did you pay it back?' });
      await repaying.getByRole('button', { name: 'Mark as repaid' }).click();
      await expect(page.getByText('It’s marked as repaid.')).toBeFocused();
      await expect(statusTag(page, 'Cancellation')).toBeVisible();
      await expect(page.getByText(/^Repaid on /)).toBeVisible();
      await expect(page.getByText(`Repayment entered by ${company.owner.name}`)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Undo repayment' })).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);

      // The two lead to each other, and the first says when it was paid.
      await page.getByRole('link', { name: number(1) }).click();
      await expect(page).toHaveURL(invoice);
      await expect(statusTag(page, 'Cancelled')).toBeVisible();
      // What was said of the cancellation stays with it.
      await expect(page.getByText('It’s marked as repaid.')).toHaveCount(0);
      await expect(page.getByText(/^Paid on /)).toBeVisible();
      await expect(page.getByRole('link', { name: number(2) })).toHaveAttribute(
        'href',
        new URL(cancellation).pathname,
      );
      await expect(more(page)).toHaveCount(0);
      expect(await axeViolations(page)).toEqual([]);

      // The corrected one starts as a copy, with the days of the delivery. The quote is free again.
      await page.getByRole('button', { name: 'Copy to a new draft' }).click();
      await expect(
        page.getByText('This is a new draft with the same content and the same days.'),
      ).toBeFocused();
      await expect(page.getByRole('region', { name: 'Before it can be issued' })).toHaveCount(0);
      await page.goto(quote);
      await expect(page.getByRole('button', { name: 'Create invoice' })).toBeVisible();

      // The list has both, and finds what was cancelled.
      await page.goto(home);
      await expect(page.getByText('Invoices: 3')).toBeVisible();
      await page.getByLabel('Status').selectOption('Cancelled');
      await expect(page.getByRole('table').getByRole('link')).toHaveText([number(1)]);
      await page.getByLabel('Status').selectOption('Cancellation');
      await expect(page.getByRole('table').getByRole('link')).toHaveText([number(2)]);
      expect(await axeViolations(page)).toEqual([]);
    });
  }

  test('a page that’s behind changes nothing, and shows how the invoice looks now', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await giveInvoices(company.slug, [
      { reference: 'Seating', customer: kafe, price: 25500, status: 'issued' },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await open(page, `/c/${company.slug}/invoices`, 'Seating');
    await expect(statusTag(page, 'Open')).toBeVisible();

    // The same invoice in another tab, where it's paid first.
    const other = await page.context().newPage();
    await other.goto(page.url());
    await other.getByRole('button', { name: 'Mark as paid' }).click();
    await other.getByRole('region').getByRole('button', { name: 'Mark as paid' }).click();
    await expect(statusTag(other, 'Paid')).toBeVisible();
    await other.close();

    await more(page).click();
    await page.getByRole('menuitem', { name: 'Cancel invoice' }).click();
    await page.getByRole('button', { name: 'Cancel the invoice' }).click();
    await page.getByLabel('Code from your authenticator app').fill(e2eCode());
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(
      page.getByText('Something in this invoice changed in the meantime.'),
    ).toBeFocused();
    await expect(statusTag(page, 'Paid')).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Cancel invoice/ })).toHaveCount(0);
  });

  test('an overdue invoice is in the bell, and a Manager enters its payment', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    const manager = await freshPerson({
      twoFactor: true,
      workspace: company.slug,
      role: 'manager',
      name: 'Johan Ek',
    });
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await giveInvoices(company.slug, [
      { reference: 'Seating', customer: kafe, price: 25500, status: 'issued', daysAgo: 31 },
    ]);
    await tellOfOverdueInvoices();
    await signIn(page, baseURL ?? '', manager.email, company.slug);
    await page.goto(`/c/${company.slug}`);
    await page.getByRole('button', { name: /^Notifications/ }).click();
    const number = new RegExp(`F-\\d{4}-0001 is overdue`);
    await page.getByRole('menuitem', { name: number }).click();
    await expect(statusTag(page, 'Overdue')).toBeVisible();

    // A Manager enters the payment, and only an Owner cancels.
    await more(page).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Copy to a new draft']);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Mark as paid' }).click();
    await page.getByRole('region').getByRole('button', { name: 'Mark as paid' }).click();
    await expect(page.getByText('Payment entered by Johan Ek')).toBeVisible();
    await more(page).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Copy to a new draft', 'Undo payment']);
  });

  test('paying and cancelling fit a phone in Arabic', async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await withPreferences(page, { language: 'ar', theme: 'dark' });
    await page.setViewportSize({ width: 375, height: 812 });
    const company = await freshCompany({ country: 'DE' });
    await giveCustomers(company.slug);
    await giveDetails(company.slug);
    await giveInvoices(company.slug, [
      // One long word can't widen the page.
      {
        reference: `Sitzbank-${'Donaudampfschifffahrt'.repeat(2)}`,
        customer: kafe,
        price: 1234567,
        status: 'issued',
      },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const fits = async () => {
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
    };
    await open(page, `/c/${company.slug}/invoices`, 'Sitzbank');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.getByRole('button', { name: 'تسجيل الدفع' }).click();
    const paying = page.getByRole('region', { name: 'متى وصل المبلغ؟' });
    await expect(paying.getByLabel('تاريخ الدفع')).toBeVisible();
    await fits();
    await paying.getByRole('button', { name: 'تسجيل الدفع' }).click();
    await expect(page.getByText('سُجّلت على أنها مدفوعة.')).toBeFocused();
    await fits();
    await page.getByRole('button', { name: 'المزيد من الإجراءات للفاتورة' }).click();
    await page.getByRole('menuitem', { name: 'إلغاء الفاتورة' }).click();
    await page.getByRole('button', { name: 'إلغاء الفاتورة' }).click();
    await page.getByLabel('الرمز من تطبيق المصادقة').fill(e2eCode());
    await fits();
    await page.getByRole('button', { name: 'تأكيد' }).click();
    await expect(heading(page, `RE-${todayAt('DE', new Date()).slice(0, 4)}-0002`)).toBeVisible();
    await expect(statusTag(page, 'يجب ردّ المبلغ')).toBeVisible();
    await expect(page.getByText(/1,469,134\.73/).first()).toBeVisible();
    await fits();
    await page.goto(`/c/${company.slug}/invoices`);
    await expect(page.getByRole('table')).toBeVisible();
    await fits();
  });
});
