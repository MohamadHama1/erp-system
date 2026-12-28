// The dashboard in a real browser (SPEC-insights §4, §13, T53), the first page after signing in:
// - an Owner sees an overdue invoice, opens it, marks it as paid, and the figures follow;
// - every number leads to a list with as many in it;
// - an Employee sees their own day, and the server sends them no figures;
// - a new company is told what's empty, not shown zeros;
// - when it can't load it says so, and a page left open loads again after five minutes;
// - it fits a phone and a wide screen, in English and Arabic, for a Swedish and a German company.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// What each number counts is tested in src/server/modules/insights/.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { todayAt } from '../src/server/modules/company/today.ts';
import { addDays } from '../src/shared/days.ts';
import type { Dashboard } from '../src/shared/insights/dashboard.ts';
import { plainSpaces } from '../tests/setup/read-pdf.ts';
import {
  e2eOtherWorkspace,
  freshCompany,
  freshPerson,
  giveAppointments,
  giveCustomers,
  giveDetails,
  giveExpenses,
  giveInvoices,
  giveLeave,
  giveProjects,
  giveTasks,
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

const part = (page: Page, name: string | RegExp) =>
  page.getByRole('main').getByRole('region', { name });
const textOf = async (page: Page, name: string | RegExp) =>
  plain(await part(page, name).innerText());

/** A company with something in every part of its dashboard. */
async function busyCompany(country: 'SE' | 'DE' = 'SE') {
  const company = await freshCompany({ country });
  const workspace = company.slug;
  const owner = company.owner.email;
  const sweden = country === 'SE';
  const [elin, kim] = [
    await freshPerson({ workspace, name: 'Elin Sandberg', role: 'manager', twoFactor: true }),
    await freshPerson({ workspace, name: 'Kim Lind', twoFactor: true }),
  ];
  await giveDetails(workspace);
  await giveCustomers(workspace, 0, sweden ? undefined : e2eOtherWorkspace.slug);
  const customer = sweden ? 'Björkvikens Snickeri AB' : 'Bäckerei Körnle';
  await giveInvoices(workspace, [
    { customer, reference: 'Late', price: 8000, status: 'issued', daysAgo: 40 },
    { customer, reference: 'Not yet', price: 20_000, status: 'issued' },
    { customer, reference: 'Paid', price: 4000, status: 'issued', paidDaysAgo: 0 },
  ]);
  await giveExpenses(workspace, [
    { supplier: 'Tågbolaget', amount: 625, enteredBy: kim.email, paidBy: kim.email },
    { supplier: 'Beslagsboden', amount: 1250, enteredBy: elin.email, paidBy: elin.email },
  ]);
  const today = todayAt(country, new Date());
  await giveLeave(
    workspace,
    kim.email,
    { firstDay: addDays(today, 30), lastDay: addDays(today, 34) },
    'pending',
  );
  await giveProjects(workspace, 1);
  await giveTasks(workspace, [
    { title: 'Order the oak boards', assignee: owner, due: -3, priority: 'urgent' },
    { title: 'Call about the paint', assignee: owner, due: 0, project: 'Project 001' },
    { title: 'Plan next week', assignee: owner, due: 4 },
    { title: 'Sharpen the planes', assignee: kim.email, due: 0 },
  ]);
  // From one midnight to the next, so none of them is over, whatever the time is.
  const day = { from: `${today}T00:00`, to: `${addDays(today, 1)}T00:00` };
  await giveAppointments(workspace, [
    { title: 'Fair in town', ...day, people: [kim.email, elin.email], place: 'Hall 4' },
    { title: 'Bookkeeping', ...day, people: [owner] },
  ]);
  return { ...company, elin, kim, home: `/c/${workspace}` };
}

test.describe('the dashboard', () => {
  test('shows an overdue invoice, and follows when it’s paid', async ({ page, baseURL }) => {
    const { slug, owner, home } = await busyCompany();
    await signIn(page, baseURL ?? '', owner.email, slug);
    await page.goto(home);
    const waiting = part(page, 'Waiting for you');
    await expect(waiting).toBeVisible();
    await expect(page).toHaveTitle(/^Dashboard · /);
    expect(await textOf(page, 'Waiting for you')).toContain('SEK 10,000.00 incl. VAT');
    expect(await textOf(page, 'Money')).toMatch(
      /Income this month\s+SEK 4,000\.00\s+So far, without VAT[^]*Open invoices: 2\s+SEK 35,000\.00\s+incl\. VAT/,
    );
    expect(await axeViolations(page)).toEqual([]);

    await waiting.getByRole('link', { name: /^Overdue invoices: / }).click();
    await expect(page).toHaveURL(`${home}/invoices?status=overdue`);
    const invoice = page.getByRole('main').getByRole('table').getByRole('link');
    await expect(invoice).toHaveCount(1);
    await invoice.click();
    await page.getByRole('button', { name: 'Mark as paid' }).click();
    await page.getByRole('region').getByRole('button', { name: 'Mark as paid' }).click();
    await expect(page.getByText('It’s marked as paid.')).toBeFocused();

    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(waiting).toBeVisible();
    await expect(waiting.getByRole('link', { name: /^Overdue invoices/ })).toHaveCount(0);
    expect(await textOf(page, 'Money')).toMatch(
      /Income this month\s+SEK 12,000\.00[^]*Open invoices: 1\s+SEK 25,000\.00/,
    );
  });

  test('leads from every number to a list with as many in it', async ({ page, baseURL }) => {
    const { slug, owner, home } = await busyCompany();
    await signIn(page, baseURL ?? '', owner.email, slug);
    const rows = page.getByRole('main').getByRole('table').first().getByRole('row');
    for (const [name, link, address, count] of [
      ['Waiting for you', 'Leave requests to decide on: 1', '/staff/leave?status=pending', 1],
      ['Waiting for you', 'Expenses to decide on: 2', '/expenses?status=waiting', 2],
      ['Money', 'Not due yet: 1', '/invoices?status=open', undefined],
      ['Money', 'Overdue: 1', '/invoices?status=overdue', 1],
      ['Money', 'Monthly overview', '/expenses/overview', undefined],
      ['My tasks', 'All my tasks', '/tasks', undefined],
      [/^Today, /, 'Open the calendar', '/calendar', undefined],
    ] as const) {
      await page.goto(home);
      await part(page, name).getByRole('link', { name: link, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${home}${address.replace('?', '\\?')}`));
      if (count !== undefined) await expect(rows).toHaveCount(count + 1); // and its heads
    }

    // A task and an appointment have a page of their own.
    await page.goto(home);
    const tasks = part(page, 'My tasks');
    await expect(tasks.getByRole('listitem')).toHaveCount(2);
    await expect(tasks.getByRole('listitem').first()).toContainText('Order the oak boards');
    await expect(tasks).not.toContainText('Plan next week');
    await tasks.getByRole('link', { name: 'Order the oak boards' }).click();
    await expect(
      page.getByRole('main').getByRole('heading', { name: 'Order the oak boards' }),
    ).toBeVisible();
    await page.goBack();
    await part(page, /^Today, /)
      .getByRole('link', { name: 'Fair in town' })
      .click();
    await expect(
      page.getByRole('main').getByRole('heading', { name: 'Fair in town' }),
    ).toBeVisible();
  });

  test('shows an Employee their own day, and sends them no figures', async ({ page, baseURL }) => {
    const { slug, kim, home } = await busyCompany();
    await signIn(page, baseURL ?? '', kim.email, slug);
    const answer = page.waitForResponse((response) => response.url().endsWith('/dashboard'));
    await page.goto(home);
    await expect(part(page, 'My tasks').getByRole('listitem')).toHaveCount(1);
    await expect(part(page, 'My tasks')).toContainText('Sharpen the planes');
    const today = part(page, /^Today, /);
    await expect(today.getByRole('listitem')).toHaveCount(1);
    await expect(today).toContainText('Fair in town');
    await expect(today).toContainText('Hall 4');
    await expect(today).not.toContainText('Elin Sandberg');
    await expect(page.getByRole('main').getByRole('region')).toHaveCount(2);

    const sent = (await (await answer).json()) as Dashboard;
    expect(Object.keys(sent).sort()).toEqual(['appointments', 'tasks', 'today']);
    expect(sent.appointments.items[0]).not.toHaveProperty('people');
    expect(await axeViolations(page)).toEqual([]);
  });

  test('says what’s empty in a new company', async ({ page, baseURL }) => {
    const { slug, owner } = await freshCompany();
    await signIn(page, baseURL ?? '', owner.email, slug);
    await page.goto(`/c/${slug}`);
    await expect(part(page, 'Waiting for you')).toContainText('Nothing is waiting for you.');
    await expect(part(page, 'My tasks')).toContainText(
      'None of your tasks is due today or overdue.',
    );
    await expect(part(page, /^Today, /)).toContainText('No appointments today.');
    await expect(part(page, 'Money')).toContainText('No invoices are waiting to be paid.');
    await expect(part(page, 'Money').getByRole('link', { name: 'All invoices' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });

  test('says when it can’t load, and tries again', async ({ page, signedIn, browserErrors }) => {
    const home = await signedIn();
    let down = true;
    await page.route(/\/api\/c\/[^/]+\/dashboard$/, (route) =>
      down ? route.abort() : route.continue(),
    );
    await page.goto(home);
    await expect(
      page.getByRole('heading', { level: 2, name: 'The dashboard didn’t load' }),
    ).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    browserErrors.splice(0); // the refused requests, on purpose
    down = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(part(page, 'My tasks')).toBeVisible();
  });

  test('loads again when someone comes back after five minutes', async ({ page, baseURL }) => {
    const { slug, owner } = await freshCompany();
    await signIn(page, baseURL ?? '', owner.email, slug);
    await page.clock.install();
    await page.goto(`/c/${slug}`);
    const tasks = part(page, 'My tasks');
    await expect(tasks).toContainText('None of your tasks');
    await giveTasks(slug, [{ title: 'Order the oak boards', assignee: owner.email, due: 0 }]);
    const comeBack = () =>
      page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.clock.fastForward('04:30');
    await comeBack();
    await page.clock.fastForward(1000);
    await expect(tasks).toContainText('None of your tasks');
    await page.clock.fastForward('00:30');
    await comeBack();
    await expect(tasks).toContainText('Order the oak boards');
  });
});

for (const [language, country] of [
  ['en', 'SE'],
  ['ar', 'DE'],
  ['sv', 'SE'],
  ['de', 'DE'],
] as const) {
  for (const width of [375, 768, 1440]) {
    test(`the dashboard fits ${width} px in ${language}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
      const theme = (language === 'en') === width < 1024 ? 'dark' : 'light';
      await withPreferences(page, { language, theme });
      const { slug, owner, kim, home } = await busyCompany(country);
      for (const email of [owner.email, kim.email]) {
        await page.context().clearCookies();
        await signIn(page, baseURL ?? '', email, slug);
        await page.goto(home);
        const parts = page.getByRole('main').getByRole('region');
        await expect(parts).toHaveCount(email === kim.email ? 2 : 4);
        expect(await fitsTheScreen(page)).toBe(true);
        expect(await axeViolations(page)).toEqual([]);
        await page.evaluate(() => document.fonts.ready);
        const role = email === kim.email ? 'employee' : 'owner';
        await page.screenshot({
          path: `test-results/dashboard/${language}-${width}-${theme}-${role}.png`,
          fullPage: true,
        });
      }
    });
  }
}
