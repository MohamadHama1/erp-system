// The calendar in a real browser (SPEC-calendar §13 and §18, T47):
// - a Manager books two people who aren't free, is told who and why, saves it anyway and sees the
//   marks, and they hear of it in the bell;
// - an Employee on a phone finds their visit and moves it, and can only read one with others on it;
// - a night over the change to summer time, and an hour that doesn't exist;
// - the weeks work with the keyboard, the back button and the address;
// - nobody's change is overwritten, and a form with changes asks before it's left;
// - a device in another time zone is told whose times these are;
// - the pages fit a phone, in English and Arabic.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own. The server's rules are tested in src/server/modules/calendar/
// and tests/tenancy.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import { todayAt } from '../src/server/modules/company/today.ts';
import { mondayOf, weekNumber } from '../src/shared/calendar/week.ts';
import { addDays } from '../src/shared/days.ts';
import type { IsoDate } from '../src/shared/jurisdiction/types.ts';
import {
  freshCompany,
  freshPerson,
  giveAppointments,
  giveCustomers,
  giveLeave,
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

async function fitsTheScreen(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
}

const today = todayAt('SE', new Date());
/** A Monday far enough ahead that nothing on it is over. */
const monday = mondayOf(addDays(today, 21));
const [tuesday, wednesday, thursday] = [1, 2, 3].map((days) => addDays(monday, days)) as [
  IsoDate,
  IsoDate,
  IsoDate,
];

/** "Tuesday, January 12", as the page writes a day in English. */
const written = (day: IsoDate, year?: 'numeric') =>
  new Intl.DateTimeFormat('en', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year,
    timeZone: 'UTC',
  }).format(new Date(day));

/** One day of the week on the page. */
const dayOnPage = (page: Page, day: IsoDate) => page.getByRole('region', { name: written(day) });

const detail = (page: Page, name: string) =>
  page
    .locator('.customer-detail')
    .filter({ has: page.getByRole('term').filter({ hasText: name }) })
    .getByRole('definition');

/** Without the marks that keep a time or a name in its own direction. */
const plain = async (texts: Promise<string[]>) =>
  (await texts).map((text) => text.replace(/[\u2066-\u2069]/g, ''));

async function windowOf(
  browser: Browser,
  baseURL: string | undefined,
  email: string,
  slug: string,
  timezoneId = 'Europe/Stockholm',
): Promise<Page> {
  const context = await browser.newContext({ baseURL: baseURL ?? '', timezoneId });
  const window = await context.newPage();
  await signIn(window, baseURL ?? '', email, slug);
  return window;
}

test.describe('the calendar', () => {
  test('a Manager books two people who aren’t free, and saves it anyway', async ({
    page,
    browser,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const johan = await freshPerson({
      workspace: company.slug,
      name: 'Johan Ek',
      role: 'manager',
      twoFactor: true,
    });
    const layla = await freshPerson({
      workspace: company.slug,
      name: 'Layla Haddad',
      twoFactor: true,
    });
    const noah = await freshPerson({ workspace: company.slug, name: 'Noah Berg' });
    await giveCustomers(company.slug);
    await giveAppointments(company.slug, [
      {
        title: 'Measure the terrace',
        from: `${tuesday}T09:00`,
        to: `${tuesday}T11:00`,
        people: [layla.email],
        place: 'Lund',
      },
    ]);
    await giveLeave(company.slug, noah.email, { firstDay: monday, lastDay: thursday });
    await signIn(page, baseURL ?? '', johan.email, company.slug);

    // The week: his own first, and everyone's behind the filter.
    const home = `/c/${company.slug}/calendar`;
    await page.goto(`${home}?day=${tuesday}`);
    await expect(page).toHaveTitle('Calendar · ERP System');
    await expect(
      page.getByRole('heading', { level: 2, name: `Week ${weekNumber(tuesday)}` }),
    ).toBeVisible();
    await expect(dayOnPage(page, tuesday).getByText('Nothing booked')).toBeVisible();
    await page.getByLabel('Whose calendar').selectOption({ label: 'Everyone’s' });
    await expect(page).toHaveURL(`${home}?day=${tuesday}&who=all`);
    await expect(
      dayOnPage(page, tuesday).getByRole('link', { name: 'Measure the terrace' }),
    ).toBeVisible();
    await expect(dayOnPage(page, tuesday).getByText(/^Absent: \W?Noah Berg/)).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // The form: what's missing shows next to its field, and the first has the focus.
    await page.getByRole('link', { name: 'New appointment' }).click();
    await expect(page).toHaveURL(`${home}/new?day=${tuesday}`);
    await expect(page).toHaveTitle('New appointment · ERP System');
    const title = page.getByLabel('Title');
    const startTime = page.getByLabel('Start time');
    const add = page.getByRole('button', { name: 'Add appointment' });
    await expect(page.getByLabel('Start day')).toHaveValue(tuesday);
    await expect(page.getByRole('checkbox', { name: 'Johan Ek' })).toBeChecked();
    await expect(page.getByLabel('Notes (optional)')).toHaveAccessibleDescription(
      'Everyone in the company can read this. Leave out health and other private details.',
    );
    await page.getByRole('checkbox', { name: 'Johan Ek' }).uncheck();
    await add.click();
    await expect(title).toBeFocused();
    await expect(title).toHaveAccessibleDescription('Enter a title.');
    await expect(page.getByRole('group', { name: 'Who' })).toHaveAccessibleDescription(
      /Choose at least one person\./,
    );
    expect(await axeViolations(page)).toEqual([]);

    // The end moves along with the start.
    await title.fill('Service visit');
    await startTime.fill('10:00');
    await expect(page.getByLabel('End time')).toHaveValue('11:00');
    await page.getByRole('checkbox', { name: 'Layla Haddad' }).check();
    await page.getByRole('checkbox', { name: 'Noah Berg' }).check();
    await page.getByRole('combobox', { name: 'Customer (optional)' }).fill('Kaf');
    await page.getByRole('option').first().click();
    await add.click();

    // Nothing is saved: who isn't free then, and why.
    const warning = page.getByRole('region', { name: 'Not everyone is free then' });
    await expect(warning.getByRole('heading')).toBeFocused();
    expect(await plain(warning.getByRole('listitem').allInnerTexts())).toEqual([
      'Layla Haddad has Measure the terrace, 09:00–11:00',
      expect.stringMatching(/^Noah Berg is absent on /),
    ]);
    expect(await axeViolations(page)).toEqual([]);
    await warning.getByRole('button', { name: 'Change the time' }).click();
    await expect(startTime).toBeFocused();
    await startTime.fill('10:30');
    await expect(warning).toBeHidden();
    await add.click();
    await warning.getByRole('button', { name: 'Save anyway' }).click();

    // Its page says the same, with a way to what's in the way.
    await expect(page.getByText('Service visit is in the calendar.')).toBeVisible();
    await expect(page).toHaveTitle('Service visit · ERP System');
    const its = page.url();
    expect(await plain(detail(page, 'When').allInnerTexts())).toEqual([
      `${written(tuesday, 'numeric')}, 10:30–11:30`,
    ]);
    await expect(detail(page, 'How long')).toHaveText('1 hour');
    await expect(detail(page, 'Who')).toHaveText(/Layla Haddad\s*Noah Berg/);
    await expect(detail(page, 'Customer').getByRole('link')).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'What’s in the way' }).getByRole('link'),
    ).toHaveCount(1);
    expect(await axeViolations(page)).toEqual([]);

    // Back where he came from, with the marks on it.
    await page.getByRole('main').getByRole('link', { name: 'Calendar' }).click();
    await expect(page).toHaveURL(`${home}?day=${tuesday}&who=all`);
    const row = dayOnPage(page, tuesday).getByRole('listitem').filter({ hasText: 'Service visit' });
    await expect(row).toContainText('Double-booked: ');
    expect(await plain(row.locator('.staff-tag').allInnerTexts())).toEqual([
      'Double-booked: Layla Haddad',
      'Absent: Noah Berg',
    ]);

    // She hears of it, and it opens from the bell. It goes back to the week it's in.
    const laylas = await windowOf(browser, baseURL, layla.email, company.slug);
    await laylas.goto(`/c/${company.slug}`);
    await laylas.getByRole('button', { name: /^Notifications/ }).click();
    await laylas.getByText('Johan Ek put you on an appointment: Service visit').click();
    await expect(laylas).toHaveURL(its);
    await expect(laylas.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    await laylas.getByRole('main').getByRole('link', { name: 'Calendar' }).click();
    await expect(laylas).toHaveURL(`${home}?day=${tuesday}`);

    // Deleting asks first, and says who is told.
    await page.goto(its);
    await page.getByRole('button', { name: 'More actions for Service visit' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.getByRole('heading', { name: 'Delete Service visit?' })).toBeFocused();
    await expect(page.getByText(/The people on it are told/)).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Delete appointment' }).click();
    await expect(page.getByText('Service visit was deleted.')).toBeVisible();
    await laylas.reload();
    await laylas.getByRole('button', { name: /^Notifications/ }).click();
    await expect(laylas.getByText(/^Johan Ek deleted an appointment on /)).toBeVisible();
    await laylas.context().close();
  });

  test('an Employee on a phone moves their own visit, and reads one with others on it', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const company = await freshCompany();
    const layla = await freshPerson({
      workspace: company.slug,
      name: 'Layla Haddad',
      twoFactor: true,
    });
    await giveAppointments(company.slug, [
      {
        title: 'Site visit',
        from: `${wednesday}T09:00`,
        to: `${wednesday}T10:00`,
        people: [layla.email],
        place: 'Storgatan 4, Lund',
      },
      {
        title: 'Weekly meeting',
        from: `${thursday}T08:30`,
        to: `${thursday}T09:00`,
        people: [layla.email, company.owner.email],
      },
    ]);
    await signIn(page, baseURL ?? '', layla.email, company.slug);
    const home = `/c/${company.slug}/calendar`;
    await page.goto(`${home}?day=${wednesday}`);
    await expect(dayOnPage(page, wednesday).getByText('Storgatan 4, Lund')).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    // Her own moves, and the end with it.
    await page.getByRole('link', { name: 'Site visit' }).click();
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page).toHaveTitle('Edit Site visit · ERP System');
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByText(/^It’s for you alone\./)).toBeVisible();
    await page.getByLabel('Start time').fill('13:15');
    await expect(page.getByLabel('End time')).toHaveValue('14:15');
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    expect(await plain(detail(page, 'When').allInnerTexts())).toEqual([
      `${written(wednesday, 'numeric')}, 13:15–14:15`,
    ]);
    expect(await fitsTheScreen(page)).toBe(true);

    // Someone else is on this one: it can be read, and its form says why it can't be changed.
    await page.getByRole('main').getByRole('link', { name: 'Calendar' }).click();
    await page.getByRole('link', { name: 'Weekly meeting' }).click();
    const why = page.getByText(
      'Others are on this appointment, so only Owners and Managers can change it.',
    );
    await expect(why).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^More actions/ })).toHaveCount(0);
    await page.goto(`${page.url()}/edit`);
    await expect(
      page.getByRole('heading', { name: 'You can’t change this appointment' }),
    ).toBeVisible();
    await expect(why).toBeVisible();
    await expect(page.getByLabel('Title')).toHaveCount(0);
  });

  test('a night over the change to summer time is an hour shorter, and one hour doesn’t exist', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    // The last Sunday of the next March.
    const year = Number(today.slice(0, 4)) + (today < `${today.slice(0, 4)}-03-01` ? 0 : 1);
    const sunday = addDays(
      mondayOf(`${year}-03-31`),
      new Date(`${year}-03-31`).getUTCDay() === 0 ? 6 : -1,
    );
    await page.goto(`/c/${company.slug}/calendar/new?day=${addDays(sunday, -1)}`);
    await page.getByLabel('Title').fill('Night shift');
    await page.getByLabel('Start time').fill('22:00');
    await page.getByLabel('End day').fill(sunday);
    await page.getByLabel('End time').fill('02:30');
    await page.getByRole('button', { name: 'Add appointment' }).click();
    const endTime = page.getByLabel('End time');
    await expect(endTime).toBeFocused();
    await expect(endTime).toHaveAccessibleDescription(
      /The clocks go forward then, so \W?02:30\W? doesn’t exist on that day\./,
    );
    await endTime.fill('06:00');
    await page.getByRole('button', { name: 'Add appointment' }).click();
    await expect(detail(page, 'How long')).toHaveText('7 hours');
    await page.goto(`/c/${company.slug}/calendar?day=${sunday}`);
    await expect(dayOnPage(page, sunday).getByRole('listitem')).toContainText('Until ');
    await expect(dayOnPage(page, addDays(sunday, -1)).getByRole('listitem')).toContainText('From ');
  });

  test('the weeks work with the keyboard, the back button and the address', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/calendar`;
    const week = (day: IsoDate) =>
      page.getByRole('heading', { level: 2, name: `Week ${weekNumber(day)}` });
    await page.goto(home);
    await expect(week(today)).toBeVisible();
    // The day it is at the company is marked.
    await expect(dayOnPage(page, today)).toHaveCount(1);
    await expect(page.locator('[aria-current="date"]')).toContainText('Today');

    const next = page.getByRole('link', { name: 'Next week' });
    await next.focus();
    await page.keyboard.press('Enter');
    const following = addDays(mondayOf(today), 7);
    await expect(page).toHaveURL(`${home}?day=${following}`);
    await expect(week(following)).toBeVisible();
    await expect(next).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(home);
    await page.goBack();
    await expect(page).toHaveURL(`${home}?day=${following}`);

    // Another day by typing it, and an address nobody can mean shows one's own week.
    await page.getByLabel('Go to a day').fill(thursday);
    await expect(page).toHaveURL(`${home}?day=${thursday}`);
    await expect(week(thursday)).toBeVisible();
    await page.goto(`${home}?day=2027-02-30&who=nobody`);
    await expect(week(today)).toBeVisible();
    await expect(page.getByLabel('Whose calendar')).toHaveValue('me');
    // Someone who isn't there.
    await page.goto(`${home}?who=00000000-0000-4000-8000-000000000000`);
    await expect(page.getByRole('heading', { name: 'That person isn’t there' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('link', { name: 'Show my calendar' }).click();
    await expect(page).toHaveURL(home);
  });

  test('nobody’s change is overwritten, and leaving a changed form asks', async ({
    page,
    browser,
    baseURL,
  }) => {
    const company = await freshCompany();
    await giveAppointments(company.slug, [
      {
        title: 'Stock count',
        from: `${tuesday}T09:00`,
        to: `${tuesday}T10:00`,
        people: [company.owner.email],
      },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/calendar?day=${tuesday}`);
    await page.getByRole('link', { name: 'Stock count' }).click();
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('Place (optional)').fill('Warehouse');

    const other = await windowOf(browser, baseURL, company.owner.email, company.slug);
    await other.goto(page.url());
    await other.getByLabel('Title').fill('Stock count, part one');
    await other.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(other.getByText('Saved.')).toBeVisible();
    await other.context().close();

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Someone else changed this appointment');
    await page.getByRole('button', { name: 'Replace mine with the current version' }).click();
    await expect(page.getByLabel('Title')).toHaveValue('Stock count, part one');
    await expect(page.getByLabel('Place (optional)')).toHaveValue('');

    await page.getByLabel('Place (optional)').fill('Warehouse');
    await page.getByRole('link', { name: 'Cancel' }).click();
    const question = page.getByRole('dialog', { name: 'Leave without saving?' });
    await question.getByRole('button', { name: 'Keep editing' }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(detail(page, 'Place')).toHaveText('Warehouse');
  });

  test('a device in another time zone is told whose times these are', async ({
    browser,
    baseURL,
  }) => {
    const company = await freshCompany();
    await giveAppointments(company.slug, [
      {
        title: 'Stock count',
        from: `${tuesday}T09:00`,
        to: `${tuesday}T10:00`,
        people: [company.owner.email],
      },
    ]);
    for (const [zone, told] of [
      ['America/New_York', 1],
      ['Europe/Berlin', 0],
    ] as const) {
      const window = await windowOf(browser, baseURL, company.owner.email, company.slug, zone);
      await window.goto(`/c/${company.slug}/calendar?day=${tuesday}`);
      const row = dayOnPage(window, tuesday).getByRole('listitem');
      await expect(row).toContainText('09:00–10:00');
      const note = window.getByText('This device is set to another time zone.');
      await expect(note).toHaveCount(told);
      await row.getByRole('link').click();
      await expect(detail(window, 'When')).toContainText('09:00–10:00');
      await expect(note).toHaveCount(told);
      await window.context().close();
    }
  });
});

for (const language of ['en', 'ar'] as const) {
  for (const width of [375, 1440]) {
    test(`the calendar’s pages fit ${width} px in ${language}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
      await withPreferences(page, {
        language,
        // Both themes, so the warning's colours are checked in each.
        theme: (language === 'en') === (width === 375) ? 'dark' : 'light',
      });
      const company = await freshCompany();
      const name = 'Karl-Friedrich Wolfeschlegelsteinhausenbergerdorff';
      const long = await freshPerson({ workspace: company.slug, name });
      await giveLeave(company.slug, long.email, { firstDay: monday, lastDay: thursday });
      await giveAppointments(company.slug, [
        {
          title: 'Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichen',
          from: `${tuesday}T09:00`,
          to: `${thursday}T11:00`,
          people: [long.email, company.owner.email],
          place: 'Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz 4',
        },
        {
          title: 'Kort',
          from: `${tuesday}T10:00`,
          to: `${tuesday}T10:05`,
          people: [company.owner.email],
        },
      ]);
      await signIn(page, baseURL ?? '', company.owner.email, company.slug);
      const check = async () => {
        expect(await fitsTheScreen(page)).toBe(true);
        expect(await axeViolations(page)).toEqual([]);
      };
      await page.goto(`/c/${company.slug}/calendar?day=${tuesday}&who=all`);
      await expect(page.getByRole('link', { name: /^Donau/ })).toHaveCount(3);
      await check();
      await page
        .getByRole('link', { name: /^Donau/ })
        .first()
        .click();
      await expect(page.locator('.calendar-warning')).toBeVisible();
      await check();
      await page.goto(`/c/${company.slug}/calendar/new?day=${tuesday}`);
      await page.locator('form input').first().fill('x');
      await page.locator('form button[type=submit]').click();
      await expect(page.locator('.calendar-warning')).toBeVisible();
      await check();
    });
  }
}
