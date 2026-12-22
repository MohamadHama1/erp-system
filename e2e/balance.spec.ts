// The leave balance in a real browser (SPEC-staff §7, §13, §16, T36):
// - someone sees what a vacation leaves before they send it, it waits beside their balance, and it
//   comes off once their manager approves it;
// - an Owner adds days to a leave year, never on top of another Owner's change, and going below zero
//   is said on the form;
// - a save that takes long doesn't disturb what the Owner does meanwhile;
// - a German company chooses the holidays only its town has, and leave isn't counted on them;
// - the pages fit a phone in Arabic.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own, and days counted from today. The server's rules are tested in
// src/server/modules/staff/balance.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import { yearText } from '../src/client/modules/staff/balance-view.ts';
import { addDays, dayIn } from '../src/shared/days.ts';
import { getJurisdiction } from '../src/shared/jurisdiction/index.ts';
import type { IsoDate, LeaveYear } from '../src/shared/jurisdiction/types.ts';
import { yearNumber } from '../src/shared/staff/balance.ts';
import { countLeave } from '../src/shared/staff/day-count.ts';
import { freshCompany, freshPerson, signIn } from './accounts.ts';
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

/** Sweden and Germany share their time zone, so it's today in both. */
const today = dayIn('Europe/Stockholm', new Date());
const yearOf = (day: IsoDate): LeaveYear => getJurisdiction('SE').leave.yearOf(day);

/** Two weeks of ten working days together, in one Swedish leave year, a few weeks from now. */
function twoWeeks(): { monday: IsoDate; friday: IsoDate; lastFriday: IsoDate; year: LeaveYear } {
  let monday = addDays(today, 21);
  const works = () => {
    const span = {
      firstDay: monday,
      firstPart: 'morning',
      lastDay: addDays(monday, 11),
      lastPart: 'afternoon',
    } as const;
    return (
      new Date(monday).getUTCDay() === 1 &&
      yearOf(monday).start === yearOf(span.lastDay).start &&
      countLeave(span, { country: 'SE', state: null, municipalDays: [] }).halfDays === 20
    );
  };
  while (!works()) monday = addDays(monday, 1);
  return {
    monday,
    friday: addDays(monday, 4),
    lastFriday: addDays(monday, 11),
    year: yearOf(monday),
  };
}

/** A company with an Owner, a Manager, and an Employee whose manager that is, all with 2FA on. */
async function companyWithTeam() {
  const company = await freshCompany();
  const { slug: workspace } = company;
  const johan = await freshPerson({
    workspace,
    twoFactor: true,
    name: 'Johan Ek',
    role: 'manager',
    manager: company.owner.email,
  });
  const layla = await freshPerson({
    workspace,
    twoFactor: true,
    name: 'Layla Haddad',
    manager: johan.email,
  });
  return { ...company, staff: `/c/${workspace}/staff`, johan, layla };
}

/** Someone else's browser, signed in, beside the test's own page. */
async function anotherBrowser(browser: Browser, origin: string, email: string, slug: string) {
  const context = await browser.newContext({ baseURL: origin });
  const page = await context.newPage();
  await signIn(page, origin, email, slug);
  return page;
}

/** Sets the days added to a leave year as the person signed in on `page`, without the form. */
async function adjust(page: Page, origin: string, body: object): Promise<void> {
  const answer = await page.request.get('/api/csrf-token');
  const { token } = (await answer.json()) as { token: string };
  const address = new URL(page.url()).pathname.replace('/c/', '/api/c/');
  const saved = await page.request.put(`${address}/adjustment`, {
    headers: { origin, 'x-csrf-token': token },
    data: body,
  });
  expect(saved.status()).toBe(200);
}

const vacationDays = (page: Page) => page.getByRole('region', { name: 'Vacation days' });
/** Opens someone's page and shows one leave year's balance. */
async function showYear(page: Page, address: string, year: LeaveYear) {
  await page.goto(address);
  const card = vacationDays(page);
  await card.getByLabel('Leave year').selectOption(year.start);
  await expect(card.getByLabel('Leave year')).toHaveValue(year.start);
  await expect(card.locator('[aria-busy="true"]')).toHaveCount(0);
  return card;
}

test.describe('the leave balance', () => {
  test('vacation waits beside the balance, and comes off once it’s approved', async ({
    page,
    browser,
    baseURL,
  }) => {
    const origin = baseURL ?? '';
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await companyWithTeam();
    const { monday, friday, year } = twoWeeks();
    const name = yearText(year, 'en');
    await signIn(page, origin, company.layla.email, company.slug);
    const card = await showYear(page, company.staff, year);
    // Sweden's minimum, and nothing taken yet.
    await expect(card.getByRole('status')).toHaveText('25 for the year − 0 approved = 25 left');
    await expect(card.getByRole('button')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);

    await page.getByRole('link', { name: 'Ask for leave' }).click();
    await page.getByLabel('First day').fill(monday);
    await page.getByLabel('Last day').fill(friday);
    const afterwards = `Left of ${name} after this leave: 20`;
    await expect(page.getByText(afterwards)).toBeVisible();
    // Only vacation takes days.
    await page.getByLabel('Type of leave').selectOption({ label: 'Special leave' });
    await expect(page.getByText('Working days: 5')).toBeVisible();
    await expect(page.getByText(afterwards)).toHaveCount(0);
    await page.getByLabel('Type of leave').selectOption({ label: 'Vacation' });
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Your request is sent.')).toBeVisible();
    await expect(page.getByText(afterwards)).toBeVisible();
    const request = new URL(page.url()).pathname;

    await showYear(page, company.staff, year);
    await expect(card.getByText('25 for the year − 0 approved = 25 left')).toBeVisible();
    await expect(card.getByText('Waiting for an answer: 5')).toBeVisible();

    const johans = await anotherBrowser(browser, origin, company.johan.email, company.slug);
    await johans.goto(request);
    await expect(johans.getByText(afterwards)).toBeVisible();
    await johans.getByRole('button', { name: 'Approve' }).click();
    await expect(johans.getByText('The leave is approved.')).toBeVisible();
    await expect(johans.getByText(afterwards)).toHaveCount(0);
    await johans.context().close();

    await showYear(page, company.staff, year);
    await expect(card.getByRole('status')).toHaveText('25 for the year − 5 approved = 20 left');
  });

  test('an Owner adds and takes off days, and the form says when there are too few', async ({
    page,
    browser,
    baseURL,
  }) => {
    const origin = baseURL ?? '';
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await companyWithTeam();
    const { monday, lastFriday, year } = twoWeeks();
    const name = yearText(year, 'en');
    await signIn(page, origin, company.owner.email, company.slug);
    await page.goto(company.staff);
    await page.getByRole('table').getByRole('link', { name: 'Layla Haddad' }).click();
    const laylas = new URL(page.url()).pathname;
    const card = await showYear(page, laylas, year);

    const open = card.getByRole('button', { name: 'Add or take off days' });
    await open.click();
    const days = card.getByLabel(`Days added to ${name}`);
    await expect(days).toBeFocused();
    await days.fill('2.3');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(days).toHaveAccessibleDescription(
      /Enter whole or half days, up to 60, like 2\.5\./,
    );
    await expect(days).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await days.fill('2,5');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(
      card.getByText('25 for the year + 2.5 added − 0 approved = 27.5 left'),
    ).toBeVisible();
    await expect(card.getByText(`The days for ${name} are saved.`)).toBeVisible();
    await expect(open).toBeFocused();

    // Another Owner changes them while this one types: neither is lost, or added twice.
    await open.click();
    await expect(days).toHaveValue('2.5');
    await days.fill('-20');
    await adjust(page, origin, { year: yearNumber(year), from: 5, to: 2 });
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(days).toHaveAccessibleDescription(/Someone else changed these days meanwhile\./);
    await expect(days).toHaveValue('-20');
    await expect(card.getByText('25 for the year + 1 added − 0 approved = 26 left')).toBeVisible();
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(
      card.getByText('25 for the year − 20 taken off − 0 approved = 5 left'),
    ).toBeVisible();

    const form = await anotherBrowser(browser, origin, company.layla.email, company.slug);
    await form.goto(`${company.staff}/leave/new`);
    await form.getByLabel('First day').fill(monday);
    await form.getByLabel('Last day').fill(lastFriday);
    await expect(form.getByText(`Left of ${name} after this leave: -5`)).toBeVisible();
    await expect(form.getByText('That’s more than there is. Days too many: 5')).toBeVisible();
    expect(await axeViolations(form)).toEqual([]);
    // It's said, and not refused: the manager decides.
    await form.getByRole('button', { name: 'Send' }).click();
    await expect(form.getByText('Your request is sent.')).toBeVisible();
    await form.context().close();
  });

  test('a slow save leaves alone what the Owner did meanwhile', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await companyWithTeam();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(company.staff);
    await page.getByRole('table').getByRole('link', { name: 'Layla Haddad' }).click();
    const card = vacationDays(page);
    const choice = card.getByLabel('Leave year');
    const [current, next] = [yearOf(today), yearOf(addDays(yearOf(today).end, 1))];
    await expect(choice).toHaveValue(current.start);

    /** Holds the next save back until it's let go, and then answers it with `status`, if given. */
    const holdSave = async (status?: number) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        '**/adjustment',
        async (route) => {
          await held;
          await (status === undefined ? route.continue() : route.fulfill({ status, json: {} }));
        },
        { times: 1 },
      );
      return async () => {
        const answered = page.waitForResponse('**/adjustment');
        release();
        await (await answered).finished();
      };
    };

    // The answer about one leave year doesn't take the page back from another.
    const days = card.getByRole('textbox');
    const open = card.getByRole('button', { name: 'Add or take off days' });
    const letGo = await holdSave();
    await open.click();
    await days.fill('2');
    await card.getByRole('button', { name: 'Save' }).click();
    await choice.selectOption(next.start);
    await expect(card.getByText('25 for the year − 0 approved = 25 left')).toBeVisible();
    await letGo();
    await expect(open).toBeVisible();
    await expect(choice).toHaveValue(next.start);
    await choice.selectOption(current.start);
    await expect(card.getByText('25 for the year + 2 added − 0 approved = 27 left')).toBeVisible();

    // A problem with a save that was cancelled isn't there when the form opens again.
    const refuse = await holdSave(422);
    await open.click();
    await days.fill('3');
    await card.getByRole('button', { name: 'Save' }).click();
    await days.press('Escape');
    await refuse();
    await open.click();
    await expect(days).toHaveValue('2');
    await expect(days).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('a German company chooses the holidays only its town has', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany({ country: 'DE' });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/settings/company`);
    const taxes = page.getByRole('region', { name: 'Taxes' });
    const town = taxes.getByRole('group', { name: 'Public holidays only some towns have' });
    await taxes.getByLabel('Bundesland').selectOption('NW');
    await expect(town).toHaveCount(0);
    await taxes.getByLabel('Bundesland').selectOption('BY');
    await expect(town.getByRole('checkbox')).toHaveCount(2);
    await taxes.getByLabel('Bundesland').selectOption('SN');
    const corpusChristi = town.getByRole('checkbox', { name: 'Fronleichnam' });
    await corpusChristi.check();
    expect(await axeViolations(page)).toEqual([]);
    await taxes.getByRole('button', { name: 'Save' }).click();
    await expect(taxes.getByText('Saved.')).toBeVisible();
    await page.reload();
    await expect(corpusChristi).toBeChecked();

    // The next Fronleichnam is a Thursday, and its week has no other holiday in Sachsen.
    const thisYear = Number(today.slice(0, 4));
    const thursday = [thisYear, thisYear + 1]
      .flatMap((year) => getJurisdiction('DE').holidays(year, { state: 'NW' }))
      .find(({ id, date }) => id === 'corpus-christi' && date > addDays(today, 7))?.date;
    if (thursday === undefined) throw new Error('there is a Fronleichnam within a year');
    await page.goto(`/c/${company.slug}/staff/leave/new`);
    await page.getByLabel('First day').fill(addDays(thursday, -3));
    await page.getByLabel('Last day').fill(addDays(thursday, 1));
    await expect(page.getByText('Working days: 4')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'Fronleichnam' })).toBeVisible();
  });

  test('the pages fit a phone in Arabic', async ({ page, baseURL }) => {
    const origin = baseURL ?? '';
    const company = await companyWithTeam();
    await withPreferences(page, { language: 'ar', theme: 'dark' });
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, origin, company.owner.email, company.slug);
    await page.goto(company.staff);
    await page.getByRole('table').getByRole('link', { name: 'Layla Haddad' }).click();
    const card = page.getByRole('region', { name: 'أيام الإجازة السنوية' });
    await card.getByRole('button', { name: 'إضافة أيام أو خصمها' }).click();
    const days = card.getByRole('textbox');
    // Arabic digits, as an Arabic keyboard types them.
    await days.fill('-٢٧');
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await card.getByRole('button', { name: 'حفظ' }).click();
    await expect(card.getByText('الإجازة الموافق عليها أكثر من الأيام المتاحة.')).toBeVisible();
    await expect(card.getByText('27 مخصومة')).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    const german = await freshCompany({ country: 'DE' });
    await page.context().clearCookies();
    await signIn(page, origin, german.owner.email, german.slug);
    await page.goto(`/c/${german.slug}/settings/company`);
    await page.getByLabel('Bundesland').selectOption('BY');
    await expect(page.getByRole('checkbox', { name: 'Mariä Himmelfahrt' })).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
  });
});
