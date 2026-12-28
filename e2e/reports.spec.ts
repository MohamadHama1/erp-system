// The reports in a real browser (SPEC-insights §5, §13, T54):
// - what was paid is in its month, in the chart and the table, and with the customer who paid it;
// - pointing at a month in the chart, or tapping it, shows that month's income;
// - a deleted customer isn't named, and a name leads to the customer;
// - open invoices are in their age group, and the links lead to lists with as many in them;
// - an Employee is told who may open it, and the server sends them nothing;
// - a new company is told what's empty, and when it can't load it says so;
// - it fits a phone and a wide screen in all four languages, for a Swedish and a German company, and in
//   Arabic the months run from right to left.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// The sums are tested against figures worked out by hand in src/server/modules/insights/.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { todayAt } from '../src/server/modules/company/today.ts';
import { incomeUntil } from '../src/shared/insights/reports.ts';
import { plainSpaces } from '../tests/setup/read-pdf.ts';
import {
  e2eCode,
  e2eOtherWorkspace,
  freshCompany,
  freshPerson,
  giveCustomers,
  giveDetails,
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
const plain = (text: string) => plainSpaces(text.replace(/[\u2066-\u2069\u200e]/g, ''));

const main = (page: Page) => page.getByRole('main');
const part = (page: Page, name: string | RegExp) => main(page).getByRole('region', { name });
/** What each row of a part's table says, one text a cell. */
const rowsOf = async (page: Page, name: string | RegExp) => {
  const rows = part(page, name).getByRole('row');
  const texts = await rows.evaluateAll((all) =>
    all.map((row) =>
      [...row.children]
        .filter((cell) => cell.getAttribute('aria-hidden') !== 'true')
        .map((cell) => cell.textContent),
    ),
  );
  return texts.map((cells) => cells.map(plain));
};

const today = () => todayAt('SE', new Date());
/** The twelve months of the report, the oldest first, as "March 2027". */
const monthNames = () =>
  incomeUntil(new Map(), today().slice(0, 7)).months.map(({ month }) =>
    new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${month}-01`),
    ),
  );
const overTime = 'Income over the last 12 months';
const byCustomer = /^Customers with the most income in \d{4}$/;
const byAge = 'Open invoices by age';
const snickeri = 'Björkvikens Snickeri AB';

test.describe('the reports', () => {
  test('have what was paid, who paid it, and what’s still open', async ({ page, baseURL }) => {
    const { slug, owner } = await freshCompany();
    const home = `/c/${slug}`;
    await giveDetails(slug);
    await giveCustomers(slug);
    await giveCustomers(slug, 1);
    await giveInvoices(slug, [
      { customer: snickeri, reference: 'A', price: 7500, status: 'issued', paidDaysAgo: 0 },
      {
        customer: 'Customer 001',
        reference: 'B',
        price: 2500,
        status: 'issued',
        paidDaysAgo: 0,
      },
      { customer: snickeri, reference: 'C', price: 1000, status: 'issued' },
      { customer: snickeri, reference: 'D', price: 2000, status: 'issued', daysAgo: 45 },
      { customer: snickeri, reference: 'E', price: 3000, status: 'issued', daysAgo: 75 },
      { customer: snickeri, reference: 'F', price: 4000, status: 'issued', daysAgo: 120 },
      { customer: snickeri, reference: 'G', price: 5000, status: 'issued', daysAgo: 130 },
    ]);
    await signIn(page, baseURL ?? '', owner.email, slug);
    await page.goto(home);
    await page.getByRole('navigation').getByRole('link', { name: 'Reports', exact: true }).click();
    await expect(page).toHaveURL(`${home}/reports`);
    await expect(part(page, overTime)).toBeVisible();
    await expect(page).toHaveTitle(/^Reports · /);
    expect(await axeViolations(page)).toEqual([]);

    const months = monthNames();
    expect(await rowsOf(page, overTime)).toEqual([
      ['Month', 'Income'],
      ...months.slice(0, -1).map((month) => [month, 'SEK 0.00']),
      [`${months.at(-1)} so far`, 'SEK 10,000.00'],
      ['Total', 'SEK 10,000.00'],
    ]);
    // For a screen reader the chart is one sentence.
    const said = await part(page, overTime).getByRole('img').getAttribute('aria-label');
    expect(plain(said ?? '')).toBe(
      `Chart of the income of each month from ${months[0]} to ${months.at(-1)}. ` +
        'Altogether: SEK 10,000.00. The table below has the numbers.',
    );
    expect(await rowsOf(page, byCustomer)).toEqual([
      ['Customer', 'Income', 'Share'],
      [snickeri, 'SEK 7,500.00', '75%'],
      ['Customer 001', 'SEK 2,500.00', '25%'],
      ['Total', 'SEK 10,000.00', '100%'],
    ]);
    // Each is due 30 days after it was issued, and has 25% VAT.
    expect(await rowsOf(page, byAge)).toEqual([
      ['Age', 'Amount', 'Invoices'],
      ['Not due yet', 'SEK 1,250.00', '1'],
      ['1–30 days late', 'SEK 2,500.00', '1'],
      ['31–60 days late', 'SEK 3,750.00', '1'],
      ['More than 60 days late', 'SEK 11,250.00', '2'],
      ['Total', 'SEK 18,750.00', '5'],
    ]);

    // Every link leads to as many as it says, or to what the figures are made of.
    const rows = main(page).getByRole('table').first().getByRole('row');
    for (const [link, status, count] of [
      ['Not due yet: 1', 'open', 1],
      ['Overdue: 4', 'overdue', 4],
    ] as const) {
      await part(page, byAge).getByRole('link', { name: link, exact: true }).click();
      await expect(page).toHaveURL(`${home}/invoices?status=${status}`);
      await expect(rows).toHaveCount(count + 1); // and its heads
      await page.goBack();
    }
    await part(page, overTime).getByRole('link', { name: 'Monthly overview' }).click();
    await expect(page).toHaveURL(`${home}/expenses/overview`);
    await page.goBack();

    // A name leads to the customer, and without them it's gone, though what they paid stays.
    await part(page, byCustomer).getByRole('link', { name: 'Customer 001' }).click();
    await expect(main(page).getByRole('heading', { name: 'Customer 001' })).toBeVisible();
    await page.getByRole('button', { name: 'More actions for Customer 001' }).click();
    await page.getByRole('menuitem', { name: 'Delete permanently' }).click();
    await page.getByLabel('Type the customer’s name to confirm').fill('Customer 001');
    await page.getByRole('button', { name: 'Delete Customer 001' }).click();
    await page.getByLabel('Code from your authenticator app').fill(e2eCode());
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page).toHaveURL(`${home}/customers`);
    await page.goto(`${home}/reports`);
    await expect(part(page, byCustomer)).toBeVisible();
    expect(await rowsOf(page, byCustomer)).toEqual([
      ['Customer', 'Income', 'Share'],
      [snickeri, 'SEK 7,500.00', '75%'],
      ['Deleted customers', 'SEK 2,500.00', '25%'],
      ['Total', 'SEK 10,000.00', '100%'],
    ]);
    await expect(main(page)).not.toContainText('Customer 001');
  });

  test('show a month’s income when it’s pointed at in the chart', async ({ page, baseURL }) => {
    const { slug, owner } = await freshCompany();
    await giveDetails(slug);
    await giveCustomers(slug);
    await giveInvoices(slug, [
      { customer: snickeri, reference: 'A', price: 7500, status: 'issued', paidDaysAgo: 0 },
    ]);
    await signIn(page, baseURL ?? '', owner.email, slug);
    await page.goto(`/c/${slug}/reports`);
    const figure = part(page, overTime).locator('.report-figure');
    const strips = page.locator('.chart-touch');
    await expect(strips).toHaveCount(12);
    const text = async () => (await figure.innerText()).split(/\s*\n\s*/).map(plain);
    const all = ['Last 12 months', 'SEK 7,500.00'];
    expect(await text()).toEqual(all);

    const months = monthNames();
    await strips.first().hover();
    expect(await text()).toEqual([months[0], 'SEK 0.00']);
    await strips.last().hover();
    expect(await text()).toEqual([`${months.at(-1)} so far`, 'SEK 7,500.00']);
    await part(page, overTime).getByRole('heading').hover();
    expect(await text()).toEqual(all);

    // A finger taps: once to see it, and again to go back.
    const tap = () => strips.first().dispatchEvent('pointerup', { pointerType: 'touch' });
    await tap();
    await expect(figure).toContainText(months[0] ?? '');
    await tap();
    await expect(figure).toContainText('Last 12 months');
  });

  test('are for Owners and Managers, and say so to an Employee', async ({ page, baseURL }) => {
    const { slug } = await freshCompany();
    const kim = await freshPerson({ workspace: slug, name: 'Kim Lind', twoFactor: true });
    const elin = await freshPerson({
      workspace: slug,
      name: 'Elin Sandberg',
      role: 'manager',
      twoFactor: true,
    });
    const asked: string[] = [];
    page.on('request', (request) => asked.push(new URL(request.url()).pathname));
    await signIn(page, baseURL ?? '', kim.email, slug);
    await page.goto(`/c/${slug}/reports`);
    await expect(main(page).getByRole('heading', { level: 2 })).toHaveText(
      'You can’t open this page',
    );
    await expect(page.getByRole('link', { name: 'Reports', exact: true })).toHaveCount(0);
    expect(asked.filter((path) => path.startsWith('/api/') && path.endsWith('/reports'))).toEqual(
      [],
    );

    await page.context().clearCookies();
    await signIn(page, baseURL ?? '', elin.email, slug);
    await page.goto(`/c/${slug}/reports`);
    // A new company: each part says what's missing, and none shows a row of zeros.
    await expect(part(page, overTime)).toContainText('No income in the last 12 months.');
    await expect(part(page, byCustomer)).toContainText('No customer has paid an invoice this year');
    await expect(part(page, byAge)).toContainText('No invoices are waiting to be paid.');
    await expect(main(page).getByRole('table')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('say when they can’t load, and try again', async ({ page, signedIn, browserErrors }) => {
    const home = await signedIn();
    let down = true;
    await page.route(/\/api\/c\/[^/]+\/reports$/, (route) =>
      down ? route.abort() : route.continue(),
    );
    await page.goto(`${home}/reports`);
    await expect(
      page.getByRole('heading', { level: 2, name: 'The reports didn’t load' }),
    ).toBeVisible();
    browserErrors.splice(0); // the refused requests, on purpose
    down = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(part(page, overTime)).toBeVisible();
  });
});

for (const [language, country] of [
  ['en', 'SE'],
  ['ar', 'DE'],
  ['sv', 'SE'],
  ['de', 'DE'],
] as const) {
  for (const width of [360, 768, 1440]) {
    test(`the reports fit ${width} px in ${language}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
      const theme = (language === 'en') === width < 1024 ? 'dark' : 'light';
      await withPreferences(page, { language, theme });
      const { slug, owner } = await freshCompany({ country });
      await giveDetails(slug);
      await giveCustomers(slug, 0, country === 'SE' ? undefined : e2eOtherWorkspace.slug);
      await giveCustomers(slug, 12);
      const known = country === 'SE' ? snickeri : 'Bäckerei Körnle';
      // More customers than there's room for, large amounts, and something in each age group.
      await giveInvoices(slug, [
        ...Array.from({ length: 12 }, (_, i) => ({
          customer: `Customer ${String(i + 1).padStart(3, '0')}`,
          reference: `Paid ${i}`,
          price: 1_234_567 - i * 98_765,
          status: 'issued' as const,
          paidDaysAgo: 0,
        })),
        ...[0, 45, 75, 120].map((daysAgo) => ({
          customer: known,
          reference: `Open ${daysAgo}`,
          price: 9000 + daysAgo * 100,
          status: 'issued' as const,
          daysAgo,
        })),
      ]);
      await signIn(page, baseURL ?? '', owner.email, slug);
      await page.goto(`/c/${slug}/reports`);
      const parts = main(page).getByRole('region');
      await expect(parts).toHaveCount(3);
      const chart = parts.first().getByRole('img');
      await expect(chart).toBeVisible();
      // The ten with the most, everyone else, the total and the heads.
      await expect(parts.nth(1).getByRole('row')).toHaveCount(13);
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);

      // The months in reading order, and no text outside the chart.
      const drawn = await chart.evaluate((svg) => {
        const box = svg.getBoundingClientRect();
        const strips = [...svg.querySelectorAll('.chart-touch')].map(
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
      // The bars start at one place, the first is the longest, and none leaves its row.
      const bars = await parts.nth(1).evaluate(
        (one, rtl) =>
          [...one.querySelectorAll('.report-bar > span')].map((bar) => {
            const { left, right, width } = bar.getBoundingClientRect();
            const room = bar.parentElement?.getBoundingClientRect().width ?? 0;
            return { start: Math.round(rtl ? right : left), width, fits: width <= room + 0.5 };
          }),
        language === 'ar',
      );
      expect(bars).toHaveLength(10);
      expect(new Set(bars.map(({ start }) => start)).size).toBe(1);
      expect(bars.every(({ fits }) => fits)).toBe(true);
      const widths = bars.map((bar) => bar.width);
      expect(widths).toEqual([...widths].sort((a, b) => b - a));
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `test-results/reports/${language}-${width}-${theme}.png`,
        fullPage: true,
      });
    });
  }
}
