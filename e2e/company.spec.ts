// The company page in a real browser (SPEC-company §10, T27): a Swedish Owner in English at 1440 px
// and a German Owner in Arabic at 375 px each fill the page from empty until "Before you send an
// invoice" is gone, bank details ask for a code, the logo goes up and comes off, the country moves
// before the first document, and a Manager doesn't see the page. axe-core passes on each. Each test
// has a company of its own, so no other test's saves touch its details.
// The server's rules (Owner only, encryption, re-auth, locks, the logo checks) are API-tested in
// src/server/modules/company/company.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { cmykJpeg } from '../tests/fixtures/images.ts';
import { e2eCode, freshCompany, signIn } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';
import { latestEmailTo } from './mailpit.ts';

const manager = 'johan.ek@nordvik-lund.example';

async function axeViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  return results.violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );
}

/** Nothing runs off the side of the screen. */
async function fitsTheScreen(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
}

test.describe('company details', () => {
  test('a Swedish Owner fills in the company until invoices have what they need', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await page.goto(await signIn(page, baseURL ?? '', company.owner.email, company.slug));

    // From the account menu, as a person would.
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('menuitem', { name: 'Company details' }).click();
    await expect(page).toHaveURL(`/c/${company.slug}/settings/company`);
    await expect(page.getByRole('heading', { level: 2, name: 'Company details' })).toBeVisible();

    const ready = page.getByRole('region', { name: 'Before you send an invoice' });
    await expect(ready.getByRole('listitem')).toHaveText([
      'Street address',
      'Postal code',
      'City',
      'Organisationsnummer',
      'Momsregistreringsnummer',
      'Aktiebolag',
      'Bankgiro, Plusgiro or IBAN',
    ]);
    expect(await axeViolations(page)).toEqual([]);

    const details = page.getByRole('region', { name: 'Company', exact: true });
    await expect(details.getByLabel('Company name')).toHaveValue(company.name);
    await details.getByLabel('Street address').fill('Storgatan 3');
    await details.getByLabel('Postal code').fill('111 47');
    await details.getByLabel('City').fill('Stockholm');
    await details.getByRole('button', { name: 'Save' }).click();
    await expect(details.getByText('Saved.')).toBeVisible();
    await expect(ready.getByRole('listitem')).toHaveText([
      'Organisationsnummer',
      'Momsregistreringsnummer',
      'Aktiebolag',
      'Bankgiro, Plusgiro or IBAN',
    ]);

    // Each missing item takes you to its field; a typo is caught before anything is sent.
    const taxes = page.getByRole('region', { name: 'Taxes' });
    const orgNumber = taxes.getByLabel('Organisationsnummer');
    await ready.getByRole('button', { name: 'Organisationsnummer' }).click();
    await expect(orgNumber).toBeFocused();
    await orgNumber.fill('559123-4562');
    await taxes.getByRole('button', { name: 'Save' }).click();
    await expect(orgNumber).toBeFocused();
    await expect(orgNumber).toHaveAccessibleDescription(
      /The check digit doesn't match\. Look for a typo\./,
    );
    expect(await axeViolations(page)).toEqual([]);

    await orgNumber.fill('559123-4561');
    await taxes.getByLabel('Momsregistreringsnummer').fill('SE559123456101');
    await taxes.getByLabel('F-skatt').check();
    await taxes.getByRole('button', { name: 'Save' }).click();
    await expect(taxes.getByText('Saved.')).toBeVisible();
    await expect(orgNumber).toHaveValue('559123-4561');
    await expect(ready.getByRole('listitem')).toHaveText([
      'Aktiebolag',
      'Bankgiro, Plusgiro or IBAN',
    ]);

    // Only an aktiebolag has a seat, and once it says it's one, invoices need that too (T43).
    await expect(taxes.getByLabel('Säte')).toHaveCount(0);
    await ready.getByRole('button', { name: 'Aktiebolag' }).click();
    await expect(taxes.getByLabel('Aktiebolag')).toBeFocused();
    await taxes.getByLabel('Aktiebolag').selectOption('Yes');
    await taxes.getByRole('button', { name: 'Save' }).click();
    await expect(ready.getByRole('listitem')).toHaveText(['Säte', 'Bankgiro, Plusgiro or IBAN']);
    await taxes.getByLabel('Säte').fill('Stockholm');
    await taxes.getByRole('button', { name: 'Save' }).click();
    await expect(ready.getByRole('listitem')).toHaveText(['Bankgiro, Plusgiro or IBAN']);
    await expect(page.getByText('told Skatteverket where they are')).toBeVisible();

    // Bank details ask for a code, then save, and every Owner hears about it, without the number.
    const bank = page.getByRole('region', { name: 'Bank details' });
    await bank.getByLabel('Bankgiro').fill('991-2346');
    await bank.getByRole('button', { name: 'Save bank details' }).click();
    await expect(bank.getByRole('heading', { level: 4, name: "Confirm it's you" })).toBeVisible();
    const code = bank.getByLabel('Code from your authenticator app');
    await expect(code).toBeFocused();
    await code.fill(e2eCode());
    await bank.getByRole('button', { name: 'Confirm' }).click();
    await expect(bank.getByText('Saved. Every Owner got an email about it.')).toBeVisible();
    await expect(bank.getByLabel('Bankgiro')).toHaveValue('991-2346');
    await expect(ready).toHaveCount(0);
    const email = await latestEmailTo(page.request, company.owner.email);
    expect(email).toContain('Bankgiro');
    expect(email).not.toContain('2346');

    // The logo goes up, shows, and comes off again.
    await page.locator('input[type="file"]').setInputFiles('tests/fixtures/logo-32.jpg');
    const logo = page.getByRole('img', { name: `${company.name} logo` });
    await expect(logo).toBeVisible();
    await expect(page.getByRole('button', { name: 'Replace logo' })).toBeFocused();
    await expect
      .poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(32);
    // One in print colours shows here, but a PDF can't hold it (T44).
    const notPrinted = page.getByText('A PDF can’t hold this logo');
    await expect(notPrinted).toHaveCount(0);
    await page
      .locator('input[type="file"]')
      .setInputFiles({ name: 'print.jpg', mimeType: 'image/jpeg', buffer: cmykJpeg() });
    await expect(notPrinted).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(notPrinted).toHaveCount(0);
    await expect(logo).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Upload a logo' })).toBeFocused();

    // Everything is still there after a reload.
    await page.reload();
    await expect(page.getByLabel('Street address')).toHaveValue('Storgatan 3');
    await expect(page.getByLabel('F-skatt')).toBeChecked();
    await expect(page.getByRole('region', { name: 'Before you send an invoice' })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('a German Owner fills it in, in Arabic on a phone', async ({ page, baseURL }) => {
    await withPreferences(page, { language: 'ar' });
    await page.setViewportSize({ width: 375, height: 812 });
    const company = await freshCompany({ country: 'DE' });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/settings/company`);

    await expect(page.getByRole('heading', { level: 2, name: 'بيانات الشركة' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const ready = page.getByRole('region', { name: 'قبل أن ترسل فاتورة' });
    await expect(ready).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    const details = page.getByRole('region', { name: 'الشركة', exact: true });
    await details.getByLabel('عنوان الشارع').fill('Rheinuferstraße 8');
    await details.getByLabel('الرمز البريدي').fill('50667');
    await details.getByLabel('المدينة').fill('Köln');
    await details.getByRole('button', { name: 'حفظ', exact: true }).click();
    await expect(details.getByText('تم الحفظ.')).toBeVisible();

    // The German terms stay German; a GmbH also gives its register details and directors.
    const taxes = page.getByRole('region', { name: 'الضرائب' });
    await expect(taxes.getByLabel('Handelsregisternummer')).toHaveCount(0);
    await taxes.getByLabel('Bundesland').selectOption({ label: 'Nordrhein-Westfalen' });
    await taxes.getByLabel('Rechtsform').selectOption('gmbh');
    await taxes.getByLabel('Steuernummer').fill('21/815/08150');
    await taxes.getByLabel('Sitz der Gesellschaft').fill('Köln');
    await taxes.getByLabel('Registergericht').fill('Amtsgericht Köln');
    await taxes.getByLabel('Handelsregisternummer').fill('HRB 12345');
    await taxes.getByLabel('Geschäftsführer').fill('Jonas Albrecht\nLena Albrecht');
    await taxes.getByRole('button', { name: 'حفظ', exact: true }).click();
    await expect(taxes.getByText('تم الحفظ.')).toBeVisible();
    await expect(ready.getByRole('listitem')).toHaveText(['IBAN']);

    const bank = page.getByRole('region', { name: 'البيانات المصرفية' });
    await expect(bank.getByLabel('Bankgiro')).toHaveCount(0);
    await bank.getByLabel('IBAN').fill('DE89 3704 0044 0532 0130 00');
    await bank.getByRole('button', { name: 'حفظ البيانات المصرفية' }).click();
    const code = bank.getByLabel('الرمز من تطبيق المصادقة');
    await expect(code).toBeFocused();
    expect(await fitsTheScreen(page)).toBe(true);
    await code.fill(e2eCode());
    await bank.getByRole('button', { name: 'تأكيد' }).click();
    await expect(bank.getByText('تم الحفظ. تلقى كل مالك رسالة بريد إلكتروني بذلك.')).toBeVisible();
    await expect(bank.getByLabel('IBAN')).toHaveValue('DE89370400440532013000');
    await expect(ready).toHaveCount(0);

    // Numbers read left to right even on a right-to-left page.
    await expect(page.getByLabel('Steuernummer')).toHaveAttribute('dir', 'ltr');
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    // The page works down to 360 px (SPEC-company §10).
    await page.setViewportSize({ width: 360, height: 800 });
    expect(await fitsTheScreen(page)).toBe(true);
  });

  test('the Owner moves the company to Germany before its first document', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/settings/company`);

    const country = page.getByRole('region', { name: 'Country' });
    await expect(country).toContainText(
      `${company.name} follows Sweden's rules for taxes, invoices and days off.`,
    );
    await country.getByRole('button', { name: 'Change country' }).click();
    await expect(country).toContainText('The tax and bank details are cleared');
    await country.getByRole('button', { name: 'Move to Germany' }).click();
    const code = country.getByLabel('Code from your authenticator app');
    await expect(code).toBeFocused();
    await code.fill(e2eCode());
    await country.getByRole('button', { name: 'Confirm' }).click();

    await expect(
      page.getByText(`${company.name} now follows Germany's rules.`, { exact: false }),
    ).toBeVisible();
    await expect(country).toContainText(`${company.name} follows Germany's rules`);
    await expect(page.getByLabel('Steuernummer')).toBeVisible();
    await expect(page.getByLabel('Organisationsnummer')).toHaveCount(0);
    await expect(page.getByLabel('Invoice numbers')).toHaveValue('RE-{YYYY}-{0001}');
    expect(await axeViolations(page)).toEqual([]);
  });

  test('a Manager has no company page', async ({ page, signedIn }) => {
    const home = await signedIn(manager);
    await page.goto(home);
    await page.getByRole('button', { name: 'Account' }).click();
    await expect(page.getByRole('menuitem', { name: 'Members' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Company details' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.goto(`${home}/settings/company`);
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: 'Only an Owner can change the company details',
      }),
    ).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });
});
