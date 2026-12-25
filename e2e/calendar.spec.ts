// The calendar in a real browser (SPEC-calendar §13 and §18, T47 to T49):
// - a Manager books two people who aren't free, is told who and why, saves it anyway and sees the
//   marks, and they hear of it in the bell;
// - an Employee on a phone finds their visit and moves it, and can only read one with others on it;
// - a night over the change to summer time, and an hour that doesn't exist;
// - the weeks and days work with the keyboard, the back button and the address;
// - on the hour grid, appointments are where their times are and side by side when they overlap, what
//   doesn't fit is counted, an empty half hour opens the form, and a line shows the current time;
// - the staff view has a column per person, with the absent part of their day shaded, and is a list
//   grouped by person on a phone; with many people the names and hours stay in sight;
// - nobody's change is overwritten, and a form with changes asks before it's left;
// - a device in another time zone is told whose times these are;
// - the pages fit a phone, in English and Arabic.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own. The server's rules are tested in src/server/modules/calendar/
// and tests/tenancy.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Browser, Locator, Page } from '@playwright/test';
import { todayAt } from '../src/server/modules/company/today.ts';
import { mondayOf, weekNumber } from '../src/shared/calendar/week.ts';
import { addDays } from '../src/shared/days.ts';
import { momentAt } from '../src/shared/time-zone.ts';
import type { IsoDate } from '../src/shared/jurisdiction/types.ts';
import {
  freshCompany,
  freshPerson,
  giveAppointments,
  giveCustomers,
  giveLeave,
  signIn,
  switchOff,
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

/** How high an hour is on the grid, which shows from 07:00 when nothing is earlier. */
const hourPx = 64;

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('it isn’t on the page');
  return { ...box, end: box.x + box.width, bottom: box.y + box.height };
}

/** Where something is on its day's grid, in hours from the first one. */
async function hoursInto(page: Page, day: IsoDate, locator: Locator): Promise<number> {
  const column = await boxOf(dayOnPage(page, day).locator('.hours-column'));
  return Math.round(((await boxOf(locator)).y - column.y) * (10 / hourPx)) / 10;
}

const onGrid = (page: Page, title: string | RegExp) =>
  page.locator('.hours-item').filter({ has: page.getByRole('link', { name: title }) });

/** One person's column, or their part of the list. */
const personOnPage = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

/** "With Layla Haddad", whose name has marks around it that keep it in its own direction. */
const withPerson = (name: string) => new RegExp(`With \\W${name}\\W`);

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
    expect(await plain(row.locator('.hours-words').allInnerTexts())).toEqual([
      'Double-booked: Layla Haddad',
      'Absent: Noah Berg',
    ]);
    // There's no room for the words on it, so its icons are explained under the grid.
    await expect(row.locator('.hours-mark')).toHaveCount(2);
    await expect(page.locator('.hours-key')).toHaveText(/^Double-booked\s*Absent$/);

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

    // The week is a list here, and a day keeps its hours.
    await expect(page.locator('.hours')).toHaveCount(0);
    await page.getByRole('button', { name: 'Day', exact: true }).click();
    await expect(page).toHaveURL(`${home}?view=day&day=${wednesday}`);
    expect(await hoursInto(page, wednesday, onGrid(page, 'Site visit'))).toBe(2);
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
    await expect(page).toHaveURL(`${home}?view=day&day=${wednesday}`);
    await page.getByRole('button', { name: 'Week', exact: true }).click();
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

    // The grid goes by the clock, so the hour that's missing moves nothing: until 06:00 is at 06:00.
    await page.goto(`/c/${company.slug}/calendar?view=day&day=${sunday}`);
    const night = onGrid(page, 'Night shift');
    await expect(page.locator('.hours-label').first()).toHaveText(/05:00/);
    expect(await hoursInto(page, sunday, night)).toBe(0);
    expect(Math.round((await boxOf(night)).height / hourPx)).toBe(1);
  });

  test('appointments are where their times are, and side by side when they overlap', async ({
    page,
    browser,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const me = company.owner.email;
    const layla = await freshPerson({ workspace: company.slug, name: 'Layla Haddad' });
    await giveAppointments(company.slug, [
      { title: 'Terrace', from: `${tuesday}T09:00`, to: `${tuesday}T11:00`, people: [layla.email] },
      { title: 'Service', from: `${tuesday}T10:30`, to: `${tuesday}T11:30`, people: [layla.email] },
      { title: 'Lunch', from: `${tuesday}T12:00`, to: `${tuesday}T13:00`, people: [me] },
      // Three at once, so each of them is double-booked, the hidden ones as well.
      ...['One', 'Two', 'Three'].map((title) => ({
        title,
        from: `${wednesday}T14:00`,
        to: `${wednesday}T15:00`,
        people: [me],
      })),
      { title: 'Early', from: `${thursday}T07:15`, to: `${thursday}T07:20`, people: [me] },
    ]);
    await signIn(page, baseURL ?? '', me, company.slug);
    const home = `/c/${company.slug}/calendar`;
    await page.goto(`${home}?day=${tuesday}&who=all`);

    // Two at the same time share the width, and the one after them has all of it.
    const [terrace, service, lunch] = await Promise.all(
      ['Terrace', 'Service', 'Lunch'].map((title) => boxOf(onGrid(page, title))),
    );
    if (!terrace || !service || !lunch) throw new Error('three expected');
    expect(terrace.end).toBeLessThanOrEqual(service.x);
    expect(service.y).toBeLessThan(terrace.bottom);
    expect(lunch.x).toBe(terrace.x);
    expect(lunch.end).toBeCloseTo(service.end, 0);
    expect(await hoursInto(page, tuesday, onGrid(page, 'Terrace'))).toBe(2);
    expect(await hoursInto(page, tuesday, onGrid(page, 'Service'))).toBe(3.5);
    expect(await hoursInto(page, tuesday, onGrid(page, 'Lunch'))).toBe(5);
    // One of five minutes is still high enough to press.
    expect((await boxOf(onGrid(page, 'Early'))).height).toBeGreaterThanOrEqual(24);

    // For the keyboard it's a list by when they start, whatever lane they're in.
    await onGrid(page, 'Terrace').getByRole('link').focus();
    for (const next of [/^Service$/, /^Lunch$/, /^(One|Two|Three)$/]) {
      await page.keyboard.press('Tab');
      await expect(page.getByRole('link', { name: next })).toBeFocused();
    }
    // The other two at that time have no room beside it: they're a way to the day, which has them all.
    await page.keyboard.press('Tab');
    const more = page.getByRole('link', {
      name: `2 more on ${written(wednesday)} · Double-booked`,
    });
    await expect(more).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${home}?view=day&day=${wednesday}&who=all`);
    await expect(
      page.getByRole('heading', { level: 2, name: written(wednesday, 'numeric') }),
    ).toBeVisible();
    await expect(dayOnPage(page, wednesday).getByRole('listitem')).toHaveCount(3);
    expect(await axeViolations(page)).toEqual([]);

    // The switch works with the keyboard, keeps the day and whose it is, and Back undoes it.
    const week = page.getByRole('button', { name: 'Week', exact: true });
    await expect(week).toHaveAttribute('aria-pressed', 'false');
    await week.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${home}?day=${wednesday}&who=all`);
    await expect(week).toHaveAttribute('aria-pressed', 'true');
    await page.goBack();
    await expect(page).toHaveURL(`${home}?view=day&day=${wednesday}&who=all`);
    await page.getByRole('link', { name: 'Next day' }).click();
    await expect(page).toHaveURL(`${home}?view=day&day=${thursday}&who=all`);
    await expect(dayOnPage(page, thursday).getByRole('listitem')).toHaveCount(1);
    await page.getByRole('link', { name: 'Previous day' }).click();
    await expect(page).toHaveURL(`${home}?view=day&day=${wednesday}&who=all`);
    await page.getByRole('link', { name: 'Today' }).click();
    await expect(page).toHaveURL(`${home}?view=day&who=all`);
    await expect(dayOnPage(page, today)).toHaveCount(1);

    // A mouse opens the form from an empty half hour, with its time, and an hour from there.
    await page.goto(`${home}?day=${tuesday}&who=all`);
    const empty = { x: 40, y: 8.6 * hourPx };
    const column = dayOnPage(page, tuesday).locator('.hours-column');
    await column.hover({ position: empty });
    await expect(page.locator('.hours-slot')).toHaveText(/15:30/);
    await column.click({ position: empty });
    await expect(page).toHaveURL(`${home}/new?day=${tuesday}&time=15%3A30`);
    await expect(page.getByLabel('Start day')).toHaveValue(tuesday);
    await expect(page.getByLabel('Start time')).toHaveValue('15:30');
    await expect(page.getByLabel('End time')).toHaveValue('16:30');
    await page.getByRole('link', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(`${home}?day=${tuesday}&who=all`);

    // A finger may only be scrolling, so there it's the button that does.
    const context = await browser.newContext({
      baseURL: baseURL ?? '',
      viewport: { width: 1024, height: 900 },
      hasTouch: true,
      isMobile: true,
    });
    const tablet = await context.newPage();
    await signIn(tablet, baseURL ?? '', me, company.slug);
    await tablet.goto(`${home}?day=${tuesday}&who=all`);
    await expect(onGrid(tablet, 'Terrace')).toBeVisible();
    await dayOnPage(tablet, tuesday).locator('.hours-column').tap({ position: empty });
    await expect(tablet.locator('.hours-slot')).toHaveCount(0);
    await onGrid(tablet, 'Terrace').tap();
    await expect(tablet.getByRole('heading', { level: 2, name: 'Terrace' })).toBeVisible();
    await context.close();
  });

  test('a line shows the current time, by the clock at the company', async ({
    browser,
    baseURL,
  }) => {
    const company = await freshCompany();
    // In New York it's still early morning then, and the line is where Stockholm's clock is.
    const window = await windowOf(
      browser,
      baseURL,
      company.owner.email,
      company.slug,
      'America/New_York',
    );
    const at = momentAt('Europe/Stockholm', `${today}T10:30`);
    if (at === undefined) throw new Error('10:30 exists every day');
    await window.clock.install({ time: at });
    const home = `/c/${company.slug}/calendar`;
    const line = window.locator('.hours-now');
    for (const view of ['week', 'day']) {
      await window.goto(`${home}?view=${view}`);
      expect(await hoursInto(window, today, line)).toBe(3.5);
    }
    // In the staff view it goes across everyone's columns.
    await window.goto(`${home}?view=staff`);
    const [column, inIt] = await Promise.all([boxOf(window.locator('.hours-column')), boxOf(line)]);
    expect(Math.round(inIt.y + 1 - column.y)).toBe(3.5 * hourPx);
    await window.goto(`${home}?view=day`);
    // It moves by itself.
    await window.clock.fastForward('02:00:00');
    await expect.poll(() => hoursInto(window, today, line)).toBe(5.5);
    // Another day has none.
    await window.getByRole('link', { name: 'Next day' }).click();
    await expect(dayOnPage(window, addDays(today, 1))).toHaveCount(1);
    await expect(line).toHaveCount(0);
    await window.context().close();
  });

  test('a Manager sees the team’s day side by side, and books someone who’s free', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const workspace = company.slug;
    const johan = await freshPerson({
      workspace,
      name: 'Johan Ek',
      role: 'manager',
      twoFactor: true,
    });
    const layla = await freshPerson({ workspace, name: 'Layla Haddad' });
    const noah = await freshPerson({ workspace, name: 'Noah Berg' });
    const max = await freshPerson({ workspace, name: 'Max Falk' });
    await switchOff(max.email);
    await giveLeave(workspace, johan.email, { firstDay: wednesday, lastDay: wednesday });
    await giveLeave(workspace, noah.email, {
      firstDay: tuesday,
      firstPart: 'afternoon',
      lastDay: tuesday,
    });
    await giveAppointments(workspace, [
      {
        title: 'Terrace',
        from: `${tuesday}T09:00`,
        to: `${tuesday}T11:00`,
        people: [layla.email, johan.email],
        place: 'Lund',
      },
      { title: 'Service', from: `${tuesday}T10:30`, to: `${tuesday}T12:00`, people: [layla.email] },
      { title: 'Order', from: `${tuesday}T10:45`, to: `${tuesday}T11:30`, people: [layla.email] },
      {
        title: 'Handover',
        from: `${thursday}T08:00`,
        to: `${thursday}T09:00`,
        people: [max.email],
      },
    ]);
    await signIn(page, baseURL ?? '', johan.email, workspace);
    const home = `/c/${workspace}/calendar`;
    await page.goto(`${home}?day=${tuesday}&who=all`);
    await page.getByRole('button', { name: 'Staff', exact: true }).click();
    await expect(page).toHaveURL(`${home}?view=staff&day=${tuesday}&who=all`);

    // A column for everyone who works there, by name. It's always everyone's, so there's no filter.
    const names = page.locator('.hours').getByRole('heading', { level: 3 });
    const everyone = [company.owner.name, 'Johan Ek', 'Layla Haddad', 'Noah Berg'];
    await expect(names).toHaveText(everyone.sort());
    await expect(page.getByLabel('Whose calendar')).toHaveCount(0);
    const johans = personOnPage(page, 'Johan Ek');
    const laylas = personOnPage(page, 'Layla Haddad');
    const noahs = personOnPage(page, 'Noah Berg');

    // One with two people is in both columns, at the same time, and marked only for whom it's too much.
    await expect(page.getByRole('link', { name: 'Terrace' })).toHaveCount(2);
    const [forJohan, forLayla] = await Promise.all([
      boxOf(johans.getByRole('listitem').first()),
      boxOf(laylas.getByRole('listitem').first()),
    ]);
    expect(forJohan.y).toBe(forLayla.y);
    expect(forJohan.end).toBeLessThan(forLayla.x);
    await expect(johans).toContainText(withPerson('Layla Haddad'));
    await expect(johans).not.toContainText('Double-booked');
    await expect(laylas).toContainText(withPerson('Johan Ek'));
    await expect(laylas).toContainText('Double-booked');
    await expect(johans.getByText('Nothing booked')).toHaveCount(0);

    // Noah is absent from midday, which is five hours down.
    await expect(noahs.getByText('Absent (afternoon)')).toBeVisible();
    const [hoursThere, away] = await Promise.all([
      boxOf(noahs.locator('.hours-column')),
      boxOf(noahs.locator('.hours-away')),
    ]);
    expect(Math.round(away.y - hoursThere.y)).toBe(5 * hourPx);
    expect(Math.round(away.height)).toBe(7 * hourPx);
    await expect(page.locator('.hours-away')).toHaveCount(1);
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    // The keyboard scrolls the grid, and goes from column to column.
    const box = page.getByRole('group', { name: new RegExp(written(tuesday)) });
    await box.focus();
    for (const [column, name] of [
      [johans, 'Terrace'],
      [laylas, 'Terrace'],
      [laylas, /^2 more for \WLayla Haddad\W · Double-booked$/],
    ] as const) {
      await page.keyboard.press('Tab');
      await expect(column.getByRole('link', { name })).toBeFocused();
    }
    // What has no room is on Layla's own day, and Back leads here again.
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`view=day&day=${tuesday}&who=[0-9a-f-]{36}$`));
    await expect(dayOnPage(page, tuesday).getByRole('listitem')).toHaveCount(3);
    await page.goBack();
    await expect(page).toHaveURL(`${home}?view=staff&day=${tuesday}&who=all`);

    // An empty half hour in Noah's column is for Noah alone, at that time.
    const empty = { x: 40, y: 1.6 * hourPx };
    await noahs.locator('.hours-column').click({ position: empty });
    await expect(page).toHaveURL(/\/new\?day=[\d-]+&time=08%3A30&person=[0-9a-f-]{36}$/);
    await expect(page.getByLabel('Start time')).toHaveValue('08:30');
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(1);
    await expect(page.getByRole('checkbox', { name: 'Noah Berg' })).toBeChecked();
    await page.getByLabel('Title').fill('Paint the hall');
    await page.getByRole('button', { name: 'Add appointment' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Paint the hall' })).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Calendar' }).click();
    await expect(page).toHaveURL(`${home}?view=staff&day=${tuesday}&who=all`);
    await expect(noahs.getByRole('link', { name: 'Paint the hall' })).toBeVisible();

    // The next day Johan is absent all day.
    await page.getByRole('link', { name: 'Next day' }).click();
    await expect(page).toHaveURL(`${home}?view=staff&day=${wednesday}&who=all`);
    await expect(johans.getByText('Absent', { exact: true })).toBeVisible();
    expect((await boxOf(johans.locator('.hours-away'))).height).toBe(12 * hourPx);
    // Max was switched off, and has a column only while something is still left there.
    await expect(personOnPage(page, 'Max Falk')).toHaveCount(0);
    await page.getByRole('link', { name: 'Next day' }).click();
    const left = personOnPage(page, 'Max Falk');
    await expect(left.getByRole('link', { name: 'Handover' })).toBeVisible();
    await expect(left.getByText('Switched off')).toBeVisible();
    await left.locator('.hours-column').click({ position: { x: 40, y: 5 * hourPx } });
    await expect(page).toHaveURL(`${home}?view=staff&day=${thursday}&who=all`);

    // Back to a week it's still everyone's.
    await page.getByRole('button', { name: 'Week', exact: true }).click();
    await expect(page).toHaveURL(`${home}?day=${thursday}&who=all`);
  });

  test('an Employee sees who is absent from this week on, and books only their own time', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const workspace = company.slug;
    const layla = await freshPerson({ workspace, name: 'Layla Haddad', twoFactor: true });
    const noah = await freshPerson({ workspace, name: 'Noah Berg' });
    const lastWeek = addDays(mondayOf(today), -7);
    for (const day of [lastWeek, tuesday]) {
      await giveLeave(workspace, noah.email, { firstDay: day, lastDay: day });
    }
    await giveLeave(workspace, layla.email, { firstDay: lastWeek, lastDay: lastWeek });
    await giveAppointments(workspace, [
      {
        title: 'Site visit',
        from: `${tuesday}T09:00`,
        to: `${tuesday}T10:00`,
        people: [layla.email, noah.email],
        place: 'Storgatan 4, Lund',
      },
    ]);
    await signIn(page, baseURL ?? '', layla.email, workspace);
    const home = `/c/${workspace}/calendar`;
    const hers = personOnPage(page, 'Layla Haddad');
    const noahs = personOnPage(page, 'Noah Berg');

    // Of last week she only sees her own leave (§8).
    await page.goto(`${home}?view=staff&day=${lastWeek}`);
    await expect(hers.getByText('Absent', { exact: true })).toBeVisible();
    await expect(noahs).toBeVisible();
    await expect(noahs.getByText('Absent')).toHaveCount(0);
    await expect(page.locator('.hours-away')).toHaveCount(1);

    await page.goto(`${home}?view=staff&day=${tuesday}`);
    await expect(noahs.getByText('Absent', { exact: true }).first()).toBeVisible();
    // Noah's time isn't hers to give away.
    const empty = { x: 40, y: 8.6 * hourPx };
    await noahs.locator('.hours-column').click({ position: empty });
    await expect(page.locator('.hours-slot')).toHaveCount(0);
    await expect(page).toHaveURL(`${home}?view=staff&day=${tuesday}`);
    await hers.locator('.hours-column').click({ position: empty });
    await expect(page.getByLabel('Start time')).toHaveValue('15:30');
    await expect(page.getByText(/^It’s for you alone\./)).toBeVisible();

    // On a phone it's a list, grouped by person.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${home}?view=staff&day=${tuesday}`);
    await expect(page.locator('.hours')).toHaveCount(0);
    await expect(page.locator('.agenda').getByRole('heading', { level: 3 })).toHaveCount(3);
    await expect(personOnPage(page, company.owner.name)).toContainText('Nothing booked');
    await expect(hers.getByRole('listitem')).toContainText(withPerson('Noah Berg'));
    await expect(hers.getByText('Absent')).toHaveCount(0);
    await expect(noahs.locator('.agenda-note')).toHaveText('Absent');
    await expect(noahs.getByRole('listitem').locator('.staff-tag')).toHaveText('Absent');
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await noahs.getByRole('link', { name: 'Site visit' }).click();
    await page.getByRole('main').getByRole('link', { name: 'Calendar' }).click();
    await expect(page).toHaveURL(`${home}?view=staff&day=${tuesday}`);
  });

  test('with many people, the names and the hours stay in sight', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    const company = await freshCompany();
    const last = await freshPerson({ workspace: company.slug, name: 'Zoe Ek' });
    for (const name of ['Anna', 'Bo', 'Cem', 'Dana', 'Eva', 'Finn', 'Gun']) {
      await freshPerson({ workspace: company.slug, name: `${name} Berg` });
    }
    await giveAppointments(company.slug, [
      {
        title: 'Late visit',
        from: `${tuesday}T17:00`,
        to: `${tuesday}T18:00`,
        people: [last.email],
      },
    ]);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/calendar?view=staff&day=${tuesday}`);
    const link = personOnPage(page, 'Zoe Ek').getByRole('link', { name: 'Late visit' });
    await expect(link).toBeAttached();
    expect(await fitsTheScreen(page)).toBe(true);
    await expect(page.getByRole('heading', { name: 'Zoe Ek' })).not.toBeInViewport();

    // The keyboard brings it into sight, with whose it is and when beside it.
    await page.getByRole('group', { name: new RegExp(written(tuesday)) }).focus();
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expect(link).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('heading', { name: 'Zoe Ek' })).toBeInViewport({ ratio: 1 });
    const [heading, hour, visit, corner] = await Promise.all([
      boxOf(page.getByRole('heading', { name: 'Zoe Ek' })),
      boxOf(page.locator('.hours-label').filter({ hasText: '17:00' })),
      boxOf(onGrid(page, 'Late visit')),
      boxOf(page.locator('.hours-corner')),
    ]);
    // Its hour is at its line, beside it, and neither the names nor the hours cover it.
    expect(Math.abs(hour.y + 8 - visit.y)).toBeLessThanOrEqual(2);
    expect(visit.x).toBeGreaterThanOrEqual(corner.end);
    expect(visit.y).toBeGreaterThanOrEqual(heading.bottom);
    expect(await axeViolations(page)).toEqual([]);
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
  for (const width of [375, 768, 1440]) {
    test(`the calendar’s pages fit ${width} px in ${language}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
      await withPreferences(page, {
        language,
        // Both themes, so the warning's colours are checked in each.
        theme: (language === 'en') === width < 1024 ? 'dark' : 'light',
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
      if (width >= 768) {
        // The days go the way the language reads, and so do two at the same time.
        const [before, after] = await Promise.all(
          [monday, tuesday].map((day) => boxOf(page.locator(`section[aria-labelledby$="${day}"]`))),
        );
        const [first, second] = await Promise.all(
          [/^Donau/, 'Kort'].map((title) => boxOf(onGrid(page, title).first())),
        );
        if (!before || !after || !first || !second) throw new Error('two of each expected');
        expect(after.x > before.x).toBe(language === 'en');
        expect(second.x > first.x).toBe(language === 'en');
        // Its times still read from left to right, whole.
        await expect(onGrid(page, 'Kort').locator('.hours-time')).toHaveText(/10:00\W+10:05/);
      }
      await page.goto(`/c/${company.slug}/calendar?view=day&day=${tuesday}&who=all`);
      await expect(onGrid(page, 'Kort')).toBeVisible();
      await check();
      await page.goto(`/c/${company.slug}/calendar?view=staff&day=${tuesday}`);
      await expect(page.getByRole('link', { name: /^Donau/ })).toHaveCount(2);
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
