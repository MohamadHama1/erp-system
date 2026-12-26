// The monthly overview in a real browser (SPEC-finance §8, §14 and §16, T51):
// - an approved expense and a paid invoice show up in the right month, in the figures, the chart and
//   the table, and a month leads to its expenses;
// - pointing at a month in the chart, or tapping it, shows that month's figures;
// - an earlier year is in the address, and the back button leaves it again;
// - an Employee has no tab for it, and its address leads them to their expenses;
// - it fits a phone and a wide screen, in English and Arabic, for a Swedish and a German company, and
//   in Arabic the months run from right to left.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// The sums are tested against figures worked out by hand in src/server/modules/finance/.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { todayAt } from '../src/server/modules/company/today.ts';
import { plainSpaces } from '../tests/setup/read-pdf.ts';
import {
  freshCompany,
  freshPerson,
  giveCustomers,
  giveDetails,
  giveExpenses,
  giveInvoices,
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

const fitsTheScreen = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Without the marks that keep amounts and names in their own direction, and with plain spaces. */
const plain = (text: string) => plainSpaces(text.replace(/[\u2066-\u2069]/g, ''));

const main = (page: Page) => page.getByRole('main');
const chart = (page: Page) => main(page).getByRole('img', { name: /./ });
/** The card's figures: the year's, or those of the month that's pointed at. */
const figures = async (page: Page) =>
  (await main(page).getByRole('definition').allInnerTexts()).map(plain);
const cellsOf = async (page: Page, month: RegExp) => {
  const row = main(page)
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: month }) });
  return (await row.locator('.amount').allInnerTexts()).map(plain);
};

/** Days from a day in another year until today. */
const daysSince = (day: string) =>
  Math.round((Date.parse(todayAt('SE', new Date())) - Date.parse(day)) / 86_400_000);
const monthOf = (daysAgo: number, month: 'long' | 'short' = 'long') =>
  new Intl.DateTimeFormat('en', { month, timeZone: 'Europe/Stockholm' }).format(
    new Date(Date.now() - daysAgo * 86_400_000),
  );

test.describe('the monthly overview', () => {
  test('has what was paid and what was approved in its month, and leads to the expenses', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    const owner = company.owner.email;
    const kim = await freshPerson({ workspace: company.slug, name: 'Kim Lind' });
    await giveDetails(company.slug);
    await giveCustomers(company.slug);
    const customer = 'Björkvikens Snickeri AB';
    const thisYear = Number(todayAt('SE', new Date()).slice(0, 4));
    const lastSummer = daysSince(`${thisYear - 1}-07-01`);
    await giveInvoices(company.slug, [
      {
        customer,
        reference: 'Then',
        price: 7000,
        status: 'issued',
        daysAgo: lastSummer,
        paidDaysAgo: lastSummer,
      },
      { customer, reference: 'Now', price: 10_000, status: 'issued', daysAgo: 0, paidDaysAgo: 0 },
      { customer, reference: 'Not paid', price: 90_000, status: 'issued', daysAgo: 0 },
    ]);
    await giveExpenses(company.slug, [
      { supplier: 'Beslagsboden', amount: 1250, enteredBy: owner },
      { supplier: 'Tågbolaget', amount: 625, enteredBy: kim.email, paidBy: kim.email },
    ]);
    await signIn(page, baseURL ?? '', owner, company.slug);
    const home = `/c/${company.slug}/expenses`;

    await page.goto(home);
    await main(page).getByRole('link', { name: 'Overview', exact: true }).click();
    await expect(main(page).getByRole('heading', { name: `${thisYear} so far` })).toBeVisible();
    await expect(page).toHaveURL(`${home}/overview`);
    await expect(page).toHaveTitle(/^Overview · /);
    expect(await figures(page)).toEqual(['SEK 10,000.00', 'SEK 1,000.00', 'SEK 9,000.00']);
    const now = new RegExp(`^${monthOf(0)} so far$`);
    expect(await cellsOf(page, now)).toEqual(['SEK 10,000.00', 'SEK 1,000.00', 'SEK 9,000.00']);
    expect(await cellsOf(page, /^Total$/)).toEqual([
      'SEK 10,000.00',
      'SEK 1,000.00',
      'SEK 9,000.00',
    ]);
    // Twelve months, the total and the heads.
    await expect(main(page).getByRole('row')).toHaveCount(14);
    // For a screen reader the chart is one sentence.
    const said = plain((await chart(page).getAttribute('aria-label')) ?? '');
    expect(said).toContain('income SEK 10,000.00, expenses SEK 1,000.00, profit SEK 9,000.00');
    await expect(main(page)).toContainText('still wait for approval: 1.');
    expect(await axeViolations(page)).toEqual([]);

    // The month's expenses, whatever their status was before.
    await main(page)
      .getByRole('link', { name: `Expenses in ${monthOf(0)}` })
      .click();
    await expect(main(page).getByRole('link', { name: 'Beslagsboden' })).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Tågbolaget' })).toHaveCount(0);
    expect(new URL(page.url()).search).toMatch(/^\?status=approved&month=\d{4}-\d{2}$/);

    // What waited counts once it's approved.
    await page.goBack();
    await main(page).getByRole('link', { name: 'See what’s waiting' }).click();
    await main(page).getByRole('link', { name: 'Tågbolaget' }).click();
    await main(page).getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(main(page).getByText('Approved.', { exact: true })).toBeVisible();
    await page.goto(`${home}/overview`);
    await expect(main(page).getByRole('heading', { name: `${thisYear} so far` })).toBeVisible();
    expect(await figures(page)).toEqual(['SEK 10,000.00', 'SEK 1,500.00', 'SEK 8,500.00']);
    await expect(main(page)).not.toContainText('still wait for approval');

    // An earlier year, and back.
    await main(page)
      .getByLabel('Year', { exact: true })
      .selectOption(String(thisYear - 1));
    await expect(
      main(page).getByRole('heading', { name: String(thisYear - 1), exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(`${home}/overview?year=${thisYear - 1}`);
    expect(await figures(page)).toEqual(['SEK 7,000.00', 'SEK 0.00', 'SEK 7,000.00']);
    expect(await cellsOf(page, /^July$/)).toEqual(['SEK 7,000.00', 'SEK 0.00', 'SEK 7,000.00']);
    await page.goBack();
    await expect(main(page).getByRole('heading', { name: `${thisYear} so far` })).toBeVisible();
  });

  test('shows a month’s own figures when it’s pointed at in the chart', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    const owner = company.owner.email;
    await giveExpenses(company.slug, [
      { supplier: 'Beslagsboden', amount: 1250, enteredBy: owner },
      { supplier: 'Maskinuthyrarna', amount: 2500, enteredBy: owner, daysAgo: 400 },
    ]);
    await signIn(page, baseURL ?? '', owner, company.slug);
    const year = Number(todayAt('SE', new Date()).slice(0, 4));
    await page.goto(`/c/${company.slug}/expenses/overview`);
    const heading = main(page).getByRole('heading', { level: 2 }).first();
    await expect(heading).toHaveText(`${year} so far`);
    const strips = page.locator('.overview-touch');
    await expect(strips).toHaveCount(new Date(todayAt('SE', new Date())).getUTCMonth() + 1);

    const january = `January ${year}${(await strips.count()) === 1 ? ' so far' : ''}`;
    await strips.first().hover();
    await expect(heading).toHaveText(january);
    await strips.last().hover();
    await expect(heading).toHaveText(`${monthOf(0)} ${year} so far`);
    expect(await figures(page)).toEqual(['SEK 0.00', 'SEK 1,000.00', '-SEK 1,000.00']);
    await page.getByLabel('Year', { exact: true }).hover();
    await expect(heading).toHaveText(`${year} so far`);

    // A finger taps: once to see it, and again to go back.
    const tap = () => strips.first().dispatchEvent('pointerup', { pointerType: 'touch' });
    await tap();
    await expect(heading).toHaveText(january);
    await tap();
    await expect(heading).toHaveText(`${year} so far`);
  });

  test('is for Owners and Managers, and says so when there’s nothing yet', async ({
    page,
    browser,
    baseURL,
  }) => {
    const company = await freshCompany();
    const kim = await freshPerson({ workspace: company.slug, name: 'Kim Lind', twoFactor: true });
    const home = `/c/${company.slug}/expenses`;
    const year = todayAt('SE', new Date()).slice(0, 4);

    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`${home}/overview`);
    await expect(main(page).getByRole('heading', { name: `No figures for ${year}` })).toBeVisible();
    await expect(main(page).getByRole('table')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);

    const theirs = await browser.newContext({ baseURL: baseURL ?? '' });
    const window = await theirs.newPage();
    await signIn(window, baseURL ?? '', kim.email, company.slug);
    await window.goto(`${home}/overview`);
    await expect(main(window).getByRole('heading', { name: 'No expenses yet' })).toBeVisible();
    await expect(window).toHaveURL(home);
    await expect(main(window).getByRole('link', { name: 'Overview', exact: true })).toHaveCount(0);
    await theirs.close();
  });
});

for (const [language, country] of [
  ['en', 'SE'],
  ['ar', 'DE'],
] as const) {
  for (const width of [375, 1440]) {
    test(`the overview fits ${width} px in ${language}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
      await withPreferences(page, {
        language,
        theme: (language === 'en') === width < 1024 ? 'dark' : 'light',
      });
      const company = await freshCompany({ country });
      const enteredBy = company.owner.email;
      const year = Number(todayAt(country, new Date()).slice(0, 4)) - 1;
      // Large amounts, a loss and an empty month, in a year with all its months.
      await giveExpenses(
        company.slug,
        [2, 3, 5, 8, 12].map((month) => ({
          supplier: `Lieferant ${month}`,
          amount: month === 8 ? 9_999_999 : month * 111_111,
          enteredBy,
          daysAgo: daysSince(`${year}-${String(month).padStart(2, '0')}-15`),
        })),
      );
      await signIn(page, baseURL ?? '', enteredBy, company.slug);
      await page.goto(`/c/${company.slug}/expenses/overview?year=${year}`);
      await expect(chart(page)).toBeVisible();
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
      await expect(main(page).getByRole('row')).toHaveCount(14);

      // Where January and December are, and no text sticks out of the chart.
      const drawn = await chart(page).evaluate((svg) => {
        const box = svg.getBoundingClientRect();
        const strips = [...svg.querySelectorAll('.overview-touch')].map(
          (one) => one.getBoundingClientRect().x - box.x,
        );
        const outside = [...svg.querySelectorAll('text')].filter((text) => {
          const { left, right, top, bottom } = text.getBoundingClientRect();
          return left < box.left || right > box.right || top < box.top || bottom > box.bottom;
        });
        return { strips, outside: outside.map((text) => text.textContent) };
      });
      expect(drawn.outside).toEqual([]);
      expect(drawn.strips).toHaveLength(12);
      const inOrder = [...drawn.strips].sort((a, b) => (language === 'ar' ? b - a : a - b));
      expect(drawn.strips).toEqual(inOrder);
    });
  }
}
