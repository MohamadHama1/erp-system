// A customer's history in a real browser (SPEC-insights §6, §13, T55):
// - it's the second tab of their page, the newest first with what's coming up on top, each entry with
//   where it stands now, and each leads to its own page;
// - an Employee sees the appointments and notes, and nothing says that there's anything else;
// - "Show older" adds 20 at a time and takes the focus to the first of them;
// - when it can't load it says so, and a customer who was deleted meanwhile is gone here too;
// - it fits a phone and a wide screen in all four languages, for a Swedish and a German company.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// What each role's answer has is tested in src/server/modules/insights/history.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { formatDay } from '../src/client/lib/dates.ts';
import { todayAt } from '../src/server/modules/company/today.ts';
import { addDays } from '../src/shared/days.ts';
import { plainSpaces } from '../tests/setup/read-pdf.ts';
import {
  freshCompany,
  freshPerson,
  giveAppointments,
  giveCustomers,
  giveDetails,
  giveInvoices,
  giveNotes,
  giveQuotes,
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
const part = (page: Page, name: string) => main(page).getByRole('region', { name, exact: true });
const tab = (page: Page, name: string) =>
  main(page)
    .getByRole('navigation', { name: 'Notes or history' })
    .getByRole('link', { name, exact: true });
/** What each entry says, one text for each of its lines. */
const entriesOf = async (page: Page, name: string) => {
  const texts = await part(page, name)
    .getByRole('listitem')
    .evaluateAll((all) =>
      (all as HTMLElement[]).map((entry) => entry.innerText.split('\n').filter((text) => text)),
    );
  return texts.map((lines) => lines.map(plain));
};

const customer = 'Customer 001';
/** A day this many days ago, or still to come when it's below zero. */
const dayOf = (daysAgo: number) => addDays(todayAt('SE', new Date()), -daysAgo);
const written = (daysAgo: number) => formatDay(dayOf(daysAgo), 'en', 'medium');
const between = (daysAgo: number, from: string, to: string) => ({
  from: `${dayOf(daysAgo)}T${from}`,
  to: `${dayOf(daysAgo)}T${to}`,
});

/** Opens the customer from the list, as people do. */
async function openCustomer(page: Page, slug: string): Promise<void> {
  await page.goto(`/c/${slug}/customers`);
  await main(page).getByRole('link', { name: customer, exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: customer })).toBeVisible();
}

test.describe('a customer’s history', () => {
  test('has all that happened, the newest first, and leads there', async ({ page, baseURL }) => {
    const { slug, owner } = await freshCompany();
    await giveDetails(slug);
    await giveCustomers(slug, 1);
    await giveQuotes(slug, [
      { customer, reference: 'Terrace', price: 8000, status: 'accepted', daysAgo: 20 },
      { customer, reference: 'Fence', price: 3000, status: 'draft' },
    ]);
    await giveInvoices(slug, [
      {
        customer,
        reference: 'Terrace',
        price: 8000,
        status: 'issued',
        daysAgo: 9,
        paidDaysAgo: 2,
      },
      { customer, reference: 'Fence', price: 3000, status: 'draft' },
    ]);
    await giveAppointments(slug, [
      { title: 'Measure', ...between(15, '09:00', '10:30'), people: [owner.email], customer },
      { title: 'Second coat', ...between(-5, '13:00', '15:00'), people: [owner.email], customer },
    ]);
    await signIn(page, baseURL ?? '', owner.email, slug);
    await openCustomer(page, slug);
    await expect(tab(page, 'Notes')).toHaveAttribute('aria-current', 'page');
    await page.getByLabel('New note').fill('Call before ten.\nThey have a dog.');
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(part(page, 'Notes').getByRole('listitem')).toHaveCount(1);

    await tab(page, 'History').click();
    await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}\/history$/);
    await expect(page).toHaveTitle(`History · ${customer} · ERP System`);
    await expect(tab(page, 'History')).toHaveAttribute('aria-current', 'page');
    await expect(part(page, 'Notes')).toHaveCount(0);
    await expect(part(page, 'Coming up')).toBeVisible();
    expect(await entriesOf(page, 'Coming up')).toEqual([
      [written(-5), 'Second coat', '13:00–15:00', owner.name],
    ]);
    expect(await entriesOf(page, 'History')).toEqual([
      [written(0), `Note by ${owner.name}`, 'Call before ten. They have a dog.'],
      [
        written(9),
        expect.stringMatching(/^Invoice F-\d{4}-0001$/) as unknown,
        'Paid',
        written(2),
        'SEK 10,000.00',
      ],
      [written(15), 'Measure', '09:00–10:30', owner.name],
      [
        written(20),
        expect.stringMatching(/^Quote O-\d{4}-0001$/) as unknown,
        'Accepted',
        'SEK 10,000.00',
      ],
    ]);
    await expect(part(page, 'History')).toContainText('That’s everything the app still has.');
    expect(await axeViolations(page)).toEqual([]);

    // Each entry leads to its own page, and a note to the notes.
    const history = page.url();
    for (const [name, address] of [
      [/^Invoice/, /\/invoices\/[0-9a-f-]{36}$/],
      [/^Quote/, /\/quotes\/[0-9a-f-]{36}$/],
      [/^Measure/, /\/calendar\/[0-9a-f-]{36}$/],
      [/^Note by/, /\/customers\/[0-9a-f-]{36}$/],
    ] as const) {
      await part(page, 'History').getByRole('listitem').getByRole('link', { name }).click();
      await expect(page).toHaveURL(address);
      await page.goBack();
      await expect(page).toHaveURL(history);
    }
    // The drafts are in the lists, narrowed to this customer.
    for (const of of ['quotes', 'invoices'] as const) {
      const link = of === 'quotes' ? 'Quotes, with drafts' : 'Invoices, with drafts';
      await part(page, 'History').getByRole('link', { name: link }).click();
      await expect(page).toHaveURL(new RegExp(`/${of}\\?customer=[0-9a-f-]{36}$`));
      await expect(main(page).getByRole('row')).toHaveCount(3); // and its heads
      await expect(main(page).getByText('Draft', { exact: true }).last()).toBeVisible();
      await page.goBack();
    }
  });

  test('has appointments and notes for an Employee, and no word of more', async ({
    page,
    baseURL,
  }) => {
    const { slug, owner } = await freshCompany();
    const kim = await freshPerson({ workspace: slug, name: 'Kim Lind', twoFactor: true });
    await giveDetails(slug);
    await giveCustomers(slug, 1);
    await signIn(page, baseURL ?? '', kim.email, slug);
    await openCustomer(page, slug);
    await tab(page, 'History').click();
    await expect(part(page, 'History')).toContainText(
      'Nothing has happened yet. Appointments and notes show up here.',
    );
    const empty = await part(page, 'History').innerText();
    await giveQuotes(slug, [{ customer, reference: 'Terrace', price: 8000, status: 'sent' }]);
    await giveInvoices(slug, [{ customer, reference: 'Terrace', price: 8000, status: 'issued' }]);
    await page.reload();
    await expect(part(page, 'History')).toContainText('That’s everything the app still has.');
    expect(await part(page, 'History').innerText()).toBe(empty);
    expect(empty).not.toMatch(/quote|invoice/i);

    await giveAppointments(slug, [
      {
        title: 'Measure',
        ...between(1, '09:00', '10:30'),
        people: [owner.email, kim.email],
        customer,
      },
    ]);
    await giveNotes(slug, customer, 1);
    await page.reload();
    await expect(part(page, 'History').getByRole('listitem')).toHaveCount(2);
    expect(await entriesOf(page, 'History')).toEqual([
      [written(0), 'Note by a former member', 'Note 1'],
      [written(1), 'Measure', '09:00–10:30', `Kim Lind and ${owner.name}`],
    ]);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('shows older entries 20 at a time, and goes to the first of them', async ({
    page,
    baseURL,
    browserErrors,
  }) => {
    const { slug, owner } = await freshCompany();
    await giveCustomers(slug, 1);
    await giveNotes(slug, customer, 45);
    await giveAppointments(
      slug,
      Array.from({ length: 12 }, (_, i) => ({
        title: `Visit ${i + 1}`,
        ...between(-1 - i, '09:00', '10:00'),
        people: [owner.email],
        customer,
      })),
    );
    await signIn(page, baseURL ?? '', owner.email, slug);
    await openCustomer(page, slug);
    await tab(page, 'History').click();
    const soon = part(page, 'Coming up');
    await expect(soon.getByRole('listitem')).toHaveCount(10);
    await expect(soon.getByRole('listitem').first()).toContainText('Visit 1');
    await expect(soon).toContainText('More after these: 2');

    const entries = part(page, 'History').getByRole('listitem');
    const more = part(page, 'History').getByRole('button', { name: 'Show older' });
    await expect(entries).toHaveCount(20);
    await expect(part(page, 'History')).not.toContainText('That’s everything');
    // Once without a connection: what's shown stays, and it can be asked for again.
    let down = true;
    await page.route(/\/history\?before=/, (route) => (down ? route.abort() : route.continue()));
    await more.click();
    await expect(page.getByRole('alert')).toHaveText('The older entries didn’t load. Try again.');
    await expect(entries).toHaveCount(20);
    browserErrors.splice(0); // the refused request, on purpose
    down = false;
    await more.click();
    await expect(entries).toHaveCount(40);
    await expect(entries.nth(20)).toBeFocused();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await more.click();
    await expect(entries).toHaveCount(45);
    await expect(entries.nth(40)).toBeFocused();
    await expect(more).toHaveCount(0);
    await expect(part(page, 'History')).toContainText('That’s everything the app still has.');
    const shown = (await entriesOf(page, 'History')).map((lines) => lines.at(-1));
    expect(shown).toEqual(Array.from({ length: 45 }, (_, i) => `Note ${i + 1}`));
  });

  test('keeps a half-written note from being lost', async ({ page, baseURL }) => {
    const { slug, owner } = await freshCompany();
    await giveCustomers(slug, 1);
    await signIn(page, baseURL ?? '', owner.email, slug);
    await openCustomer(page, slug);
    await page.getByLabel('New note').fill('Half a note');
    await tab(page, 'History').click();
    const question = page.getByRole('dialog');
    await expect(question).toBeVisible();
    await question.getByRole('button').first().click();
    await expect(page.getByLabel('New note')).toHaveValue('Half a note');
    await expect(tab(page, 'Notes')).toHaveAttribute('aria-current', 'page');
  });

  test('says when it can’t load, and when the customer is gone', async ({
    page,
    baseURL,
    browserErrors,
  }) => {
    const { slug, owner } = await freshCompany();
    await giveCustomers(slug, 1);
    await signIn(page, baseURL ?? '', owner.email, slug);
    let answer: 'none' | 'gone' | 'real' = 'none';
    await page.route(/\/history$/, (route) => {
      if (route.request().resourceType() === 'document' || answer === 'real') {
        return route.continue();
      }
      return answer === 'none'
        ? route.abort()
        : route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND' } } });
    });
    await openCustomer(page, slug);
    await tab(page, 'History').click();
    await expect(page.getByRole('alert')).toHaveText('The history didn’t load.');
    browserErrors.splice(0); // the refused request, on purpose
    answer = 'real';
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(part(page, 'History')).toContainText('Nothing has happened yet.');

    answer = 'gone';
    await page.reload();
    await expect(page.getByRole('heading', { level: 2, name: 'Customer not found' })).toBeVisible();
    browserErrors.splice(0); // the 404, on purpose
  });
});

for (const [language, country] of [
  ['en', 'SE'],
  ['ar', 'DE'],
  ['sv', 'SE'],
  ['de', 'DE'],
] as const) {
  for (const width of [360, 768, 1440]) {
    test(`a history fits ${width} px in ${language}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
      const theme = (language === 'en') === width < 1024 ? 'dark' : 'light';
      await withPreferences(page, { language, theme });
      const { slug, owner } = await freshCompany({ country });
      const kim = await freshPerson({
        workspace: slug,
        name: 'Kim-Annelie Lindqvist-Bergström',
        twoFactor: true,
      });
      await giveDetails(slug);
      await giveCustomers(slug, 1);
      await giveQuotes(slug, [
        { customer, reference: 'A', price: 1_234_567, status: 'accepted', daysAgo: 40 },
        { customer, reference: 'B', price: 900, status: 'rejected', daysAgo: 38 },
        { customer, reference: 'C', price: 900, status: 'sent', daysAgo: 37, validDays: 5 },
        { customer, reference: 'D', price: 900, status: 'sent' },
      ]);
      await giveInvoices(slug, [
        {
          customer,
          reference: 'A',
          price: 1_234_567,
          status: 'issued',
          daysAgo: 36,
          paidDaysAgo: 4,
        },
        { customer, reference: 'B', price: 900, status: 'issued', daysAgo: 34 },
        { customer, reference: 'C', price: 900, status: 'issued' },
      ]);
      const people = [owner.email, kim.email];
      await giveAppointments(slug, [
        {
          title: 'Donaudampfschifffahrtsgesellschaftskapitän besuchen',
          ...between(35, '09:00', '10:30'),
          people,
          customer,
        },
        {
          title: 'Two nights',
          from: `${dayOf(33)}T20:00`,
          to: `${dayOf(31)}T06:00`,
          people,
          customer,
        },
        { title: 'زيارة ميدانية', ...between(-3, '13:00', '15:00'), people, customer },
      ]);
      await giveNotes(slug, customer, 2);
      await signIn(page, baseURL ?? '', owner.email, slug);
      await page.goto(`/c/${slug}/customers`);
      await main(page).getByRole('link', { name: customer, exact: true }).click();
      await main(page).locator('a[href$="/history"]').click();
      const lists = main(page)
        .getByRole('region')
        .filter({ has: page.getByRole('list') });
      const entries = main(page).locator('[data-entry]');
      await expect(entries).toHaveCount(12);
      await expect(lists).not.toHaveCount(0);
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
      // Nothing sticks out of its entry, and the amounts end at one line.
      const placed = await entries.evaluateAll((all, rtl) => {
        const outside = all.filter((entry) => {
          const box = entry.getBoundingClientRect();
          return [...entry.querySelectorAll('*')].some((inside) => {
            const { left, right, width: wide } = inside.getBoundingClientRect();
            return wide > 0 && (left < box.left - 1 || right > box.right + 1);
          });
        });
        const ends = [...document.querySelectorAll('.history-total')].map((total) => {
          const { left, right } = total.getBoundingClientRect();
          return Math.round(rtl ? left : right);
        });
        return { outside: outside.length, ends: new Set(ends).size };
      }, language === 'ar');
      expect(placed.outside).toBe(0);
      expect(placed.ends).toBe(1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `test-results/history/${language}-${width}-${theme}.png`,
        fullPage: true,
      });
    });
  }
}
