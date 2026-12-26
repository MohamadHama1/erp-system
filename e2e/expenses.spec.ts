// Expenses in a real browser (SPEC-finance §14 and §16, T50):
// - on a phone, an Employee hands in a photo of a receipt, which is turned upright and loses where it
//   was taken before it's sent; the Manager finds it in the bell, compares and rejects it; it's
//   corrected and sent again, approved and paid back;
// - a receipt that doesn't get through isn't lost: the saved expense offers it again;
// - a PDF comes back as the same file and only as a download, and a cancelled expense is copied with it;
// - the list opens on what waits, filters by status, month and person, and never puts the search in
//   the address;
// - nobody's answer is overwritten, and a form with changes asks before it's left;
// - deleting a person says first what they still have open;
// - the pages fit a phone, in English and Arabic, for a Swedish and a German company.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own. The server's rules are tested in src/server/modules/finance/.
import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { todayAt } from '../src/server/modules/company/today.ts';
import { addDays } from '../src/shared/days.ts';
import { gpsMarker, jpegSegment } from '../tests/fixtures/images.ts';
import { makePdf } from '../tests/fixtures/pdfs.ts';
import { plainSpaces } from '../tests/setup/read-pdf.ts';
import { freshCompany, freshPerson, giveExpenses, signIn } from './accounts.ts';
import { downloadPdfFile } from './downloads.ts';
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

async function windowOf(
  browser: Browser,
  baseURL: string | undefined,
  email: string,
  slug: string,
): Promise<Page> {
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const window = await context.newPage();
  await signIn(window, baseURL ?? '', email, slug);
  return window;
}

/** 900 × 1,200 pixels, drawn for the demo companies. */
const drawnPhoto = readFileSync('data/demo-receipts/beslagsboden.jpg');

/** The same as a phone saves it: lying on its side, with a note to turn it and where it was taken. */
const phonePhoto = Buffer.concat([
  drawnPhoto.subarray(0, 2),
  jpegSegment(
    0xe1,
    Buffer.concat([
      Buffer.from('Exif\0\0', 'latin1'),
      // Big-endian TIFF with one tag, the orientation (0x0112): 6, a quarter turn clockwise.
      Buffer.from('4d4d002a00000008000101120003000000010006000000000000', 'hex'),
      Buffer.from(gpsMarker, 'latin1'),
    ]),
  ),
  drawnPhoto.subarray(2),
]);

interface ChosenFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const photoFile: ChosenFile = { name: 'IMG_4031.jpg', mimeType: 'image/jpeg', buffer: phonePhoto };

/** Chooses a file the way a person does: with the button. */
async function choose(page: Page, button: string, file: ChosenFile): Promise<void> {
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button }).click();
  await (await choosing).setFiles(file);
}

const picked = (page: Page) => page.getByRole('img', { name: 'The receipt that will be saved' });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });

/** Fills in the form with 25% VAT, paid by the company (the first choice) unless told otherwise. */
async function fillIn(
  page: Page,
  { amount, supplier, paidBy = 1 }: { amount: string; supplier: string; paidBy?: number },
): Promise<void> {
  await field(page, 'Amount').fill(amount);
  await field(page, 'VAT').selectOption({ label: '25%' });
  await field(page, 'Supplier').fill(supplier);
  await field(page, 'Paid by').selectOption({ index: paidBy });
  await field(page, 'What it was for').fill('Screws and brackets');
}

const detail = (page: Page, name: string) =>
  page
    .locator('.customer-detail')
    .filter({ has: page.getByRole('term').filter({ hasText: name }) })
    .getByRole('definition');

/** Without the marks that keep amounts and names in their own direction, and with plain spaces. */
const plain = (text: string) => plainSpaces(text.replace(/[\u2066-\u2069]/g, ''));

const said = async (page: Page, text: string) =>
  expect.poll(async () => plain(await page.getByRole('main').innerText())).toContain(text);

const rowOf = (page: Page, supplier: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name: supplier }) });

test.describe('expenses', () => {
  test('from a photo on a phone to paid back, with a rejection on the way', async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 375, height: 812 });
    const company = await freshCompany();
    const kim = await freshPerson({ workspace: company.slug, name: 'Kim Lind', twoFactor: true });
    const anna = await freshPerson({
      workspace: company.slug,
      name: 'Anna Berg',
      role: 'manager',
      twoFactor: true,
    });
    await signIn(page, baseURL ?? '', kim.email, company.slug);
    const home = `/c/${company.slug}/expenses`;

    await page.goto(home);
    await expect(page.getByRole('heading', { name: 'No expenses yet' })).toBeVisible();
    await page.getByRole('link', { name: 'Add an expense' }).click();
    await choose(page, 'Add a photo or PDF', photoFile);
    await expect(picked(page)).toBeVisible();
    // An Employee can only name the company or themselves.
    const payers = await field(page, 'Paid by').getByRole('option').allTextContents();
    expect(payers.map(plain)).toEqual(['Choose…', 'The company', 'Kim Lind (you)']);
    await fillIn(page, { amount: '1249', supplier: 'Beslagsboden', paidBy: 2 });
    await said(page, 'VAT SEK 249.80, without VAT SEK 999.20.');
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Send for approval' }).click();

    await expect(page.getByText('Sent. An Owner or a Manager looks at it next.')).toBeVisible();
    const its = page.url();
    const photo = page.getByRole('img', { name: 'Receipt from Beslagsboden' });
    await expect(photo).toBeVisible();
    // Upright: it lay on its side in the file. Where it was taken isn't in it any more.
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]))
      .toEqual([1200, 900]);
    const stored = await page.request.get((await photo.getAttribute('src')) ?? '');
    expect(stored.headers()['content-type']).toBe('image/jpeg');
    expect(phonePhoto.includes(gpsMarker)).toBe(true);
    expect((await stored.body()).includes('GPS')).toBe(false);
    expect(await axeViolations(page)).toEqual([]);

    // The Manager's bell leads to it. There's no amount in the bell.
    const annas = await windowOf(browser, baseURL, anna.email, company.slug);
    await annas.goto(`/c/${company.slug}`);
    await annas.getByRole('button', { name: /^Notifications/ }).click();
    await annas.getByText('Kim Lind sent an expense').click();
    await rowOf(annas, 'Beslagsboden').getByRole('link').click();
    await expect(annas).toHaveURL(its);
    await expect(annas.getByRole('img', { name: 'Receipt from Beslagsboden' })).toBeVisible();
    await expect(annas.getByText('Check it against the receipt first.')).toBeVisible();
    await annas.getByRole('button', { name: 'Reject' }).click();
    await expect(annas.getByRole('heading', { name: 'Reject this expense?' })).toBeFocused();
    expect(await axeViolations(annas)).toEqual([]);
    await annas.getByLabel('Why it was rejected').fill('The receipt says 1,294.');
    await annas.getByRole('button', { name: 'Reject' }).last().click();
    await expect(annas.getByText(/^Rejected\. Whoever entered it can correct it/)).toBeVisible();

    // Kim hears why, corrects it and sends it again.
    await page.reload();
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await page.getByText('Anna Berg rejected an expense: Beslagsboden').click();
    await expect(page.getByText('The receipt says 1,294.')).toBeVisible();
    await page.getByRole('link', { name: 'Correct and send again' }).click();
    await expect(page.getByRole('img', { name: 'Receipt from Beslagsboden' })).toBeVisible();
    await field(page, 'Amount').fill('1294');
    await page.getByRole('button', { name: 'Send again' }).click();
    await expect(page.getByText('Sent again.')).toBeVisible();
    await expect(page.getByText('The receipt says 1,294.')).toHaveCount(0);

    // The Manager approves it, and enters when the money went back.
    await annas.reload();
    await annas.getByRole('button', { name: 'Approve' }).click();
    await expect(annas.getByText('Approved.', { exact: true })).toBeVisible();
    await said(annas, 'SEK 1,294.00 has to go back to Kim Lind.');
    await annas.getByRole('button', { name: 'Mark as paid back' }).click();
    await expect(annas.getByLabel('Paid back on')).toHaveValue(todayAt('SE', new Date()));
    expect(await axeViolations(annas)).toEqual([]);
    await annas.getByRole('button', { name: 'Mark as paid back' }).last().click();
    await expect(annas.getByText('Marked as paid back.')).toBeVisible();
    await said(annas, 'Kim Lind got SEK 1,294.00 back on ');
    await annas.context().close();

    await page.getByRole('main').getByRole('link', { name: 'Expenses' }).click();
    await expect(rowOf(page, 'Beslagsboden')).toContainText(/Approved\s*Paid back/);
    // It's final now.
    await rowOf(page, 'Beslagsboden').getByRole('link').click();
    await said(page, 'Approved by Anna Berg on ');
    await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'More with this expense' })).toHaveCount(0);
  });

  test('a receipt that doesn’t get through is offered again', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const company = await freshCompany();
    const kim = await freshPerson({ workspace: company.slug, name: 'Kim Lind', twoFactor: true });
    await signIn(page, baseURL ?? '', kim.email, company.slug);
    await page.goto(`/c/${company.slug}/expenses/new`);

    // What isn't a picture is refused on the phone, before anything is sent.
    const heic = { name: 'IMG_1.heic', mimeType: 'image/heic', buffer: Buffer.from('no picture') };
    await choose(page, 'Add a photo or PDF', heic);
    const add = page.getByRole('button', { name: 'Add a photo or PDF' });
    await expect(add).toHaveAccessibleDescription(/That file can’t be read here\./);

    let refused = 0;
    await page.route('**/receipt?updatedAt=*', async (route) => {
      refused += 1;
      if (refused > 1) return route.continue();
      return route.fulfill({ status: 429, json: { error: { code: 'RATE_LIMITED' } } });
    });
    await choose(page, 'Add a photo or PDF', photoFile);
    await expect(picked(page)).toBeVisible();
    await fillIn(page, { amount: '89.50', supplier: 'Parkering Centrum' });
    await page.getByRole('button', { name: 'Send for approval' }).click();

    // The expense is saved, and the photo is still here to be sent.
    await expect(page.getByRole('alert').first()).toHaveText(
      'The expense is saved, but its receipt didn’t get through. Try it again below.',
    );
    await expect(page.getByText('That’s 20 receipts this hour.')).toBeVisible();
    await expect(picked(page)).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // The server looks at the file itself, whatever the browser says it is.
    const broken = { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') };
    await choose(page, 'Choose another', broken);
    await page.getByRole('button', { name: 'Save receipt' }).click();
    await expect(page.getByText(/^That file is damaged, or holds more than/)).toBeVisible();

    await choose(page, 'Choose another', photoFile);
    await page.getByRole('button', { name: 'Save receipt' }).click();
    await expect(page.getByText('The receipt was added.')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Receipt from Parkering Centrum' })).toBeVisible();
    await expect(page.getByText('No receipt', { exact: true })).toHaveCount(0);
  });

  test('a PDF comes back as it was, and a cancelled expense is copied with it', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/expenses/new`);
    const pdf = { name: 'faktura 12.pdf', mimeType: 'application/pdf', buffer: makePdf() };
    await choose(page, 'Add a photo or PDF', pdf);
    await fillIn(page, { amount: '6400', supplier: 'Verktygsboden' });
    await said(page, `the receipt has to be a full invoice made out to ${company.name}.`);
    await expect(page.getByText('It’s approved as soon as you save it')).toBeVisible();
    await page.getByRole('button', { name: 'Save expense' }).click();

    await expect(page.getByText('Saved and approved.')).toBeVisible();
    const first = await downloadPdfFile(page);
    expect(first.name).toBe(`receipt-${todayAt('SE', new Date())}.pdf`);
    expect(first.bytes.equals(pdf.buffer)).toBe(true);
    await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);

    // An approved one is only ever cancelled, with a reason.
    await page.getByRole('button', { name: 'More with this expense' }).click();
    await page.getByRole('menuitem', { name: 'Cancel expense' }).click();
    await expect(page.getByRole('heading', { name: 'Cancel this expense?' })).toBeFocused();
    const reason = page.getByLabel('Why it was cancelled');
    await page.getByRole('button', { name: 'Cancel expense' }).click();
    await expect(reason).toBeFocused();
    await expect(reason).toHaveAccessibleDescription(/Write why it’s cancelled\./);
    expect(await axeViolations(page)).toEqual([]);
    await reason.fill('The amount was wrong');
    await page.getByRole('button', { name: 'Cancel expense' }).click();
    await expect(page.getByText('Cancelled. It doesn’t count any more.')).toBeVisible();
    await expect(page.getByText('The amount was wrong')).toBeVisible();

    await page.getByRole('link', { name: 'Copy to a new expense' }).click();
    await expect(field(page, 'Supplier')).toHaveValue('Verktygsboden');
    await field(page, 'Amount').fill('6040');
    await page.getByRole('button', { name: 'Save expense' }).click();
    await expect(page.getByText('Saved and approved.')).toBeVisible();
    await expect(detail(page, 'Amount')).toContainText('6,040.00');
    expect((await downloadPdfFile(page)).bytes.equals(pdf.buffer)).toBe(true);
  });

  test('the list opens on what waits, and keeps the search out of the address', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    const owner = company.owner.email;
    const kim = await freshPerson({ workspace: company.slug, name: 'Kim Lind' });
    await giveExpenses(company.slug, [
      { supplier: 'Bygghuset', amount: 1250, enteredBy: kim.email, paidBy: kim.email },
      {
        supplier: 'Resebutiken',
        amount: 640,
        enteredBy: kim.email,
        paidBy: kim.email,
        daysAgo: 40,
        then: [{ by: owner, decision: { action: 'approve' } }],
      },
      { supplier: 'Kontorsvaruhuset', amount: 300, enteredBy: owner, description: 'Pärmar' },
    ]);
    await signIn(page, baseURL ?? '', owner, company.slug);
    const home = `/c/${company.slug}/expenses`;
    await page.goto(home);
    const suppliers = page.getByRole('table', { name: 'Expenses' }).getByRole('link');
    await expect(suppliers).toHaveText(['Bygghuset']);
    await said(page, 'Expenses: 1. Together: SEK 1,250.00');

    await page.getByLabel('Status').selectOption({ label: 'Every status' });
    await expect(suppliers).toHaveText([
      /^(Bygghuset|Kontor)/,
      /^(Bygghuset|Kontor)/,
      'Resebutiken',
    ]);
    await said(page, 'Expenses: 3. Together: SEK 2,190.00');
    await page.getByLabel('Status').selectOption({ label: 'To pay back' });
    await expect(suppliers).toHaveText(['Resebutiken']);
    await page.getByLabel('Status').selectOption({ label: 'Every status' });
    await page.getByLabel('Person').selectOption({ label: 'Kim Lind' });
    await expect(suppliers).toHaveText(['Bygghuset', 'Resebutiken']);
    await page.getByLabel('Month').selectOption({ index: 1 });
    await expect(suppliers).toHaveText(['Bygghuset']);
    await page.getByLabel('Month').selectOption({ label: 'Every month' });
    await page.getByLabel('Person').selectOption({ label: 'Everyone' });

    // What the search is for stays out of the address: it could be read in logs and the history.
    await page.getByLabel('Search').fill('pärmar');
    await expect(suppliers).toHaveText(['Kontorsvaruhuset']);
    expect(page.url()).not.toMatch(/rmar/i);
    expect(await axeViolations(page)).toEqual([]);
    await suppliers.first().click();
    // The list has a tab with the same name as the way back, so the expense has to be open first.
    await expect(page.getByRole('heading', { name: 'Kontorsvaruhuset' })).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Expenses' }).click();
    await expect(page.getByLabel('Search')).toHaveValue('pärmar');
    await expect(suppliers).toHaveText(['Kontorsvaruhuset']);
  });

  test('an answer isn’t overwritten, and leaving a changed form asks', async ({
    page,
    browser,
    baseURL,
  }) => {
    const company = await freshCompany();
    const kim = await freshPerson({ workspace: company.slug, name: 'Kim Lind', twoFactor: true });
    await giveExpenses(company.slug, [
      { supplier: 'Bygghuset', amount: 1250, enteredBy: kim.email, paidBy: kim.email },
    ]);
    await signIn(page, baseURL ?? '', kim.email, company.slug);
    await page.goto(`/c/${company.slug}/expenses`);
    await page.getByRole('link', { name: 'Bygghuset' }).click();
    const its = page.url();
    await page.getByRole('link', { name: 'Edit' }).click();
    await field(page, 'Amount').fill('1350');
    await page.getByRole('link', { name: 'Cancel' }).click();
    const question = page.getByRole('dialog', { name: 'Leave without saving?' });
    await question.getByRole('button', { name: 'Keep editing' }).click();
    await expect(field(page, 'Amount')).toHaveValue('1350');

    const owners = await windowOf(browser, baseURL, company.owner.email, company.slug);
    await owners.goto(its);
    await owners.getByRole('button', { name: 'Approve' }).click();
    await expect(owners.getByText('Approved.', { exact: true })).toBeVisible();
    await owners.context().close();

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('This expense got an answer');
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('link', { name: 'Open the expense' }).click();
    await expect(page).toHaveURL(its);
    await expect(detail(page, 'Amount')).toContainText('1,250.00');
  });

  test('deleting a person says first what they still have open', async ({ page, baseURL }) => {
    const company = await freshCompany();
    const kim = await freshPerson({ workspace: company.slug, name: 'Kim Lind' });
    await giveExpenses(company.slug, [
      { supplier: 'Bygghuset', amount: 1250, enteredBy: kim.email, paidBy: kim.email },
      {
        supplier: 'Resebutiken',
        amount: 640,
        enteredBy: kim.email,
        paidBy: kim.email,
        then: [{ by: company.owner.email, decision: { action: 'approve' } }],
      },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/settings/members`);
    await page.getByRole('button', { name: 'Actions for Kim Lind' }).click();
    await page.getByRole('menuitem', { name: 'Delete permanently' }).click();
    const open = page.getByRole('region', { name: 'Settle their expenses first' });
    await expect(open).toContainText('Waiting for an answer: 1.');
    expect(await axeViolations(page)).toEqual([]);
    await open.getByRole('link').click();
    await expect(page.getByRole('table', { name: 'Expenses' }).getByRole('link')).toHaveText([
      /Bygghuset|Resebutiken/,
      /Bygghuset|Resebutiken/,
    ]);
  });
});

for (const [language, country] of [
  ['en', 'SE'],
  ['ar', 'DE'],
] as const) {
  for (const width of [375, 1440]) {
    test(`the expense pages fit ${width} px in ${language}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
      await withPreferences(page, {
        language,
        // Both themes, so every tag's colours are checked in each.
        theme: (language === 'en') === width < 1024 ? 'dark' : 'light',
      });
      const company = await freshCompany({ country });
      const owner = company.owner.email;
      const name = 'Karl-Friedrich Wolfeschlegelsteinhausenbergerdorff';
      const long = await freshPerson({ workspace: company.slug, name });
      const theirs = { enteredBy: long.email, paidBy: long.email };
      const approve = { by: owner, decision: { action: 'approve' } } as const;
      const repaidOn = addDays(todayAt(country, new Date()), -1);
      await giveExpenses(company.slug, [
        {
          ...theirs,
          supplier: 'Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesellschaft',
          amount: 9_999_999,
          description: 'Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichenreinigungsmittel',
        },
        { ...theirs, supplier: 'A', amount: 1, daysAgo: 3, then: [approve] },
        {
          ...theirs,
          supplier: 'B',
          amount: 2,
          daysAgo: 4,
          then: [
            approve,
            { by: owner, decision: { action: 'repay', repaidOn } },
            { by: owner, decision: { action: 'cancel', reason: 'Zweimal eingetragen' } },
          ],
        },
        {
          ...theirs,
          supplier: 'C',
          amount: 3,
          daysAgo: 5,
          then: [{ by: owner, decision: { action: 'reject', reason: 'Falscher Tag' } }],
        },
      ]);
      await signIn(page, baseURL ?? '', owner, company.slug);
      const home = `/c/${company.slug}/expenses`;
      const check = async () => {
        expect(await fitsTheScreen(page)).toBe(true);
        expect(await axeViolations(page)).toEqual([]);
      };
      const rows = page.getByRole('row').getByRole('link');
      await page.goto(`${home}?status=all`);
      await expect(rows).toHaveCount(4);
      await check();
      for (const supplier of [/^Rind/, 'B', 'C']) {
        await page.goto(`${home}?status=all`);
        await page.getByRole('link', { name: supplier, exact: true }).click();
        await expect(page.locator('.expense-parts')).toBeVisible();
        await check();
      }
      await page.goto(`${home}/new`);
      await page.locator('input[type=file]').setInputFiles(photoFile);
      await expect(page.locator('canvas')).toBeVisible();
      // Everything is missing, so every field says so.
      await page.locator('form button[type=submit]').click();
      await expect(page.locator('form .field-error').first()).toBeVisible();
      await check();
    });
  }
}
