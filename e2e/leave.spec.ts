// Leave requests and sick leave in a real browser (SPEC-staff §4, §5, §13, §16, T35):
// - someone asks for leave, sees what it costs as they choose the days, and their manager approves
//   it from the bell;
// - a rejection says why, and a request that changed meanwhile says so instead of failing;
// - sick leave is recorded at once, from the same address and title as any other leave (LOG-2), and
//   its last day moves;
// - an Owner's own leave is approved at once, and two of their leaves can't share a day;
// - the pages fit a phone in Arabic.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own, and days counted from today. The server's rules are tested in
// src/server/modules/staff/leave.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import { addDays, dayIn } from '../src/shared/days.ts';
import type { IsoDate } from '../src/shared/jurisdiction/types.ts';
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

/** The first Monday at least `weeks` from now whose week has five working days in both countries. */
function workingWeek(weeks: number): { monday: IsoDate; friday: IsoDate } {
  let monday = addDays(today, weeks * 7);
  const isWorkingWeek = () =>
    new Date(monday).getUTCDay() === 1 &&
    (['SE', 'DE'] as const).every((country) => {
      const span = {
        firstDay: monday,
        firstPart: 'morning',
        lastDay: addDays(monday, 4),
        lastPart: 'afternoon',
      } as const;
      return countLeave(span, { country, state: null, municipalDays: [] }).halfDays === 10;
    });
  while (!isWorkingWeek()) monday = addDays(monday, 1);
  return { monday, friday: addDays(monday, 4) };
}

/** One of the facts about a leave, by its name. */
const detail = (page: Page, term: string) =>
  page.getByRole('definition').and(page.locator(`dt:text-is("${term}") + dd`));
const listed = (page: Page, table: string) =>
  page
    .getByRole('table', { name: table })
    .getByRole('row')
    .filter({ has: page.getByRole('cell') });

/** A company with an Owner, a Manager, and an Employee whose manager that is, all with 2FA on. */
async function companyWithTeam(country: 'SE' | 'DE' = 'SE') {
  const company = await freshCompany({ country });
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

/** Sends leave as the person signed in on `page`, without the form, and gives its address. */
async function sendLeave(page: Page, origin: string, slug: string, leave: object): Promise<string> {
  const answer = await page.request.get('/api/csrf-token');
  const { token } = (await answer.json()) as { token: string };
  const sent = await page.request.post(`/api/c/${slug}/leave`, {
    headers: { origin, 'x-csrf-token': token },
    data: leave,
  });
  expect(sent.status()).toBe(201);
  const { id } = (await sent.json()) as { id: string };
  return `/c/${slug}/staff/leave/${id}`;
}

const vacation = (firstDay: IsoDate, lastDay: IsoDate) => ({
  type: 'vacation',
  firstDay,
  firstPart: 'morning',
  lastDay,
  lastPart: 'afternoon',
  comment: '',
});

test.describe('leave', () => {
  test('someone asks for leave, and their manager approves it from the bell', async ({
    page,
    browser,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const origin = baseURL ?? '';
    const company = await companyWithTeam();
    const { monday, friday } = workingWeek(4);
    await signIn(page, origin, company.layla.email, company.slug);
    await page.goto(company.staff);
    await expect(page.getByRole('heading', { name: 'Your leave' })).toBeVisible();
    await expect(page.getByText('No leave here yet.')).toBeVisible();
    await page.getByRole('link', { name: 'Ask for leave' }).click();
    await expect(page).toHaveTitle('Ask for leave · ERP System');
    await expect(
      page.getByText('Johan Ek decides, and you get a message in the bell.'),
    ).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // Nothing chosen: what's missing shows next to its field, and the first has the focus.
    const firstDay = page.getByLabel('First day', { exact: true });
    const lastDay = page.getByLabel('Last day', { exact: true });
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(firstDay).toBeFocused();
    await expect(firstDay).toHaveAccessibleDescription('Enter a whole date.');
    // A weekend has nothing to take off.
    await firstDay.fill(addDays(friday, 1));
    await expect(lastDay).toHaveValue(addDays(friday, 1));
    await expect(page.getByText('Working days: 0')).toBeVisible();
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(firstDay).toHaveAccessibleDescription('There’s no working day in these days.');
    expect(await axeViolations(page)).toEqual([]);

    // The count follows what's chosen: a week, then from midday on its first day.
    await firstDay.fill(monday);
    await lastDay.fill(friday);
    await expect(page.getByText('Working days: 5')).toBeVisible();
    await page.getByLabel('On the first day').selectOption({ label: 'Only the afternoon' });
    await expect(page.getByText('Working days: 4.5')).toBeVisible();
    await expect(page.getByRole('link', { name: /^Semesterlag/ })).toHaveAttribute(
      'href',
      /^https:\/\/www\.riksdagen\.se\//,
    );
    await page.getByLabel('Comment (optional)').fill('My sister’s wedding.\nBack on Monday.');
    expect(await axeViolations(page)).toEqual([]);

    // Leaving with something filled in asks first.
    await page.getByRole('link', { name: 'Cancel' }).click();
    const question = page.getByRole('dialog', { name: 'Leave without saving?' });
    await question.getByRole('button', { name: 'Keep editing' }).click();
    await expect(question).toBeHidden();
    await page.getByRole('button', { name: 'Send' }).click();

    await expect(page.getByText('Your request is sent.')).toBeVisible();
    await expect(page).toHaveTitle('Your leave · ERP System');
    await expect(detail(page, 'Working days')).toHaveText('4.5');
    await expect(detail(page, 'Days')).toContainText('(from midday)');
    await expect(page.getByText('Waiting', { exact: true })).toBeVisible();
    await expect(page.getByText('My sister’s wedding.')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    // Said once: a reload doesn't say it again.
    await page.reload();
    await expect(detail(page, 'Working days')).toHaveText('4.5');
    await expect(page.getByText('Your request is sent.')).toHaveCount(0);

    // Johan hears of it in the bell, without the type, and approves it there.
    const johans = await anotherBrowser(browser, origin, company.johan.email, company.slug);
    await johans.goto(company.staff);
    await expect(johans.getByRole('link', { name: 'Leave (Waiting for you: 1)' })).toBeVisible();
    expect(await axeViolations(johans)).toEqual([]);
    await johans.getByRole('button', { name: /^Notifications/ }).click();
    const sent = johans.getByRole('menuitem').filter({ hasText: 'Layla Haddad' });
    await expect(sent).not.toContainText(/vacation/i);
    await sent.click();
    await expect(johans).toHaveTitle('Layla Haddad · ERP System');
    await expect(johans.getByText('Nobody else on your team is away on these days.')).toBeVisible();
    await johans.getByRole('button', { name: 'Approve' }).click();
    const approved = johans.getByText('The leave is approved.');
    await expect(approved).toBeFocused();
    await expect(detail(johans, 'Approved')).toContainText('Johan Ek');
    await expect(johans.getByRole('button', { name: 'Approve' })).toHaveCount(0);
    expect(await axeViolations(johans)).toEqual([]);
    await johans.getByRole('link', { name: 'Leave', exact: true }).click();
    await expect(johans.getByText('Nobody is waiting for an answer.')).toBeVisible();
    await expect(listed(johans, 'All leave')).toHaveCount(1);
    await johans.context().close();

    // Layla sees who approved it, and can still cancel, since it hasn't started.
    await page.reload();
    await expect(detail(page, 'Approved')).toContainText('Johan Ek');
    const cancel = page.getByRole('button', { name: 'Cancel the leave' });
    await cancel.click();
    await expect(page.getByText('Cancel this leave? It can’t be undone.')).toBeFocused();
    await page.getByRole('button', { name: 'Keep it' }).click();
    await expect(cancel).toBeFocused();
    await cancel.click();
    await cancel.last().click();
    await expect(page.getByText('The leave is cancelled.')).toBeFocused();
    await expect(cancel).toHaveCount(0);
  });

  test('a rejection says why, and a request that changed meanwhile says so', async ({
    page,
    browser,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const origin = baseURL ?? '';
    const company = await companyWithTeam();
    const { slug, staff } = company;
    const soon = workingWeek(4);
    const later = workingWeek(8);
    const laylas = await anotherBrowser(browser, origin, company.layla.email, slug);
    const first = await sendLeave(laylas, origin, slug, vacation(soon.monday, soon.friday));
    const second = await sendLeave(laylas, origin, slug, vacation(later.monday, later.friday));

    await signIn(page, origin, company.johan.email, slug);
    await page.goto(`${staff}/leave`);
    await expect(page).toHaveTitle('Leave · ERP System');
    // The soonest first, so nobody waits too long.
    await expect(listed(page, 'Waiting for you')).toHaveCount(2);
    expect(await axeViolations(page)).toEqual([]);
    await listed(page, 'Waiting for you').first().getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`${first}$`));
    await page.getByRole('button', { name: 'Reject' }).click();
    const note = page.getByLabel('Note (optional)');
    await expect(note).toBeFocused();
    await expect(note).toHaveAccessibleDescription('Layla Haddad will read this.');
    expect(await axeViolations(page)).toEqual([]);
    await note.fill('The big order is that week. Could you take the one after?');
    await page.getByRole('button', { name: 'Reject the leave' }).click();
    await expect(page.getByText('The leave is rejected.')).toBeFocused();
    await laylas.goto(first);
    await expect(laylas.getByText('The big order is that week.')).toBeVisible();
    await expect(detail(laylas, 'Rejected')).toContainText('Johan Ek');
    await expect(laylas.getByRole('button', { name: 'Cancel the leave' })).toHaveCount(0);

    // Layla cancels the other one while Johan has it open.
    await page.goto(second);
    await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
    await laylas.goto(second);
    await laylas.getByRole('button', { name: 'Cancel the leave' }).click();
    await laylas.getByRole('button', { name: 'Cancel the leave' }).last().click();
    await expect(laylas.getByText('The leave is cancelled.')).toBeVisible();
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByRole('alert')).toContainText(
      'This leave changed while you had it open.',
    );
    await expect(page.getByText('Cancelled', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);

    // The list, by status, in an address the back button knows.
    await page.goto(`${staff}/leave`);
    await expect(listed(page, 'All leave')).toHaveCount(2);
    await page.getByLabel('Status').selectOption({ label: 'Rejected' });
    await expect(page).toHaveURL(/\/staff\/leave\?status=rejected$/);
    await expect(listed(page, 'All leave')).toHaveCount(1);
    await listed(page, 'All leave').getByRole('link').click();
    await page.getByRole('link', { name: 'Leave', exact: true }).click();
    await expect(page).toHaveURL(/\/staff\/leave\?status=rejected$/);
    await page.getByLabel('Whose leave').selectOption({ label: 'Yours' });
    await expect(page.getByText('No leave with this status.')).toBeVisible();

    // The same leave under Layla's work details, with nothing to ask for on her behalf.
    await page.goto(staff);
    await page.getByRole('table').getByRole('link', { name: 'Layla Haddad' }).click();
    await expect(listed(page, 'Leave')).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'Ask for leave' })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    await laylas.context().close();
  });

  test('sick leave is recorded at once, and its last day moves', async ({
    page,
    browser,
    baseURL,
  }) => {
    const origin = baseURL ?? '';
    const company = await companyWithTeam('DE');
    const { slug, staff } = company;
    // Six days in a row always have a working day in them.
    const from = addDays(today, -6);
    const until = addDays(today, -1);
    const laylas = await anotherBrowser(browser, origin, company.layla.email, slug);
    const holiday = await sendLeave(laylas, origin, slug, vacation(from, today));
    await signIn(page, origin, company.johan.email, slug);
    await page.goto(holiday);
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('The leave is approved.')).toBeVisible();

    // The address and the title are the same as for any other leave (LOG-2).
    await laylas.goto(staff);
    await laylas.getByRole('link', { name: 'Report sick' }).click();
    await expect(laylas.getByRole('heading', { level: 2, name: 'Report sick' })).toBeVisible();
    await expect(laylas).toHaveURL(new RegExp(`${staff}/leave/new$`));
    await expect(laylas).toHaveTitle('Ask for leave · ERP System');
    // Two dates and nothing else: nowhere to write what's wrong.
    await expect(laylas.locator('form input[type="date"]')).toHaveCount(2);
    await expect(laylas.locator('form textarea, form input:not([type="date"])')).toHaveCount(0);
    expect(await axeViolations(laylas)).toEqual([]);
    const firstDay = laylas.getByLabel('First day');
    await firstDay.fill(addDays(today, -15));
    await laylas.getByRole('button', { name: 'Send' }).click();
    await expect(firstDay).toBeFocused();
    await expect(firstDay).toHaveAccessibleDescription(/^Choose .+ or a later day\.$/);
    await firstDay.fill(from);
    await laylas.getByLabel('Last day, as far as you know').fill(today);
    await laylas.getByRole('button', { name: 'Send' }).click();
    await expect(laylas.getByText('Your sick leave is recorded.')).toBeVisible();
    await expect(laylas).toHaveTitle('Your leave · ERP System');
    await expect(laylas.getByText('Recorded', { exact: true })).toBeVisible();
    // It has started, so cancelling it is up to whoever approves for her.
    await expect(laylas.getByText('It has started. To cancel it, ask your manager')).toBeVisible();
    await expect(laylas.getByRole('button', { name: 'Cancel the leave' })).toHaveCount(0);
    // It fell on approved vacation, which goes back on the German law's condition.
    await expect(laylas.getByText('a doctor’s certificate covers them.')).toBeVisible();
    await expect(laylas.getByRole('link', { name: /BUrlG/ })).toHaveAttribute(
      'href',
      'https://www.gesetze-im-internet.de/burlg/__9.html',
    );
    expect(await axeViolations(laylas)).toEqual([]);

    const move = laylas.getByRole('button', { name: 'Change the last day' });
    await move.click();
    const lastDay = laylas.getByLabel('New last day');
    await expect(lastDay).toBeFocused();
    await expect(lastDay).toHaveValue(today);
    await lastDay.fill(addDays(from, -1));
    await laylas.getByRole('button', { name: 'Save' }).click();
    await expect(lastDay).toHaveAccessibleDescription('The last day is before the first.');
    expect(await axeViolations(laylas)).toEqual([]);
    await laylas.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(move).toBeFocused();
    await move.click();
    await lastDay.fill(until);
    await laylas.getByRole('button', { name: 'Save' }).click();
    await expect(laylas.getByText('The last day is changed.')).toBeFocused();
    await expect(detail(laylas, 'Last day changed')).toContainText('Layla Haddad');

    // Johan sees it, with nothing to approve, and can cancel it.
    await page.goto(laylas.url());
    await expect(page.getByText(/^Sick leave/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancel the leave' }).click();
    await expect(page.getByText('and Layla Haddad gets a message.')).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await laylas.context().close();
  });

  test('an Owner’s own leave is approved at once, and never overlaps', async ({
    page,
    browser,
    baseURL,
  }) => {
    const origin = baseURL ?? '';
    const company = await companyWithTeam();
    const { staff } = company;
    const { monday, friday } = workingWeek(4);
    await signIn(page, origin, company.owner.email, company.slug);
    const askFor = async () => {
      await page.goto(`${staff}/leave/new`);
      await page.getByLabel('First day').fill(monday);
      await page.getByLabel('Last day', { exact: true }).fill(friday);
      await page.getByRole('button', { name: 'Send' }).click();
    };
    await page.goto(`${staff}/leave/new`);
    await expect(
      page.getByText('You’re an Owner, so your leave is approved at once.'),
    ).toBeVisible();
    await askFor();
    await expect(page.getByText('Your leave is recorded and approved.')).toBeVisible();
    await expect(page.getByText('Approved', { exact: true })).toBeVisible();
    const own = page.url();

    await askFor();
    const alert = page.getByRole('alert');
    await expect(alert).toBeFocused();
    await expect(alert).toContainText('You already have leave on some of these days.');
    expect(await axeViolations(page)).toEqual([]);
    await alert.getByRole('link', { name: 'Show your leave' }).click();
    await page.getByRole('button', { name: 'Leave without saving' }).click();
    await expect(page).toHaveURL(/\/staff\/leave\?view=mine$/);
    await expect(listed(page, 'All leave')).toHaveCount(1);

    // To a colleague, it's a page that doesn't exist.
    const laylas = await anotherBrowser(browser, origin, company.layla.email, company.slug);
    await laylas.goto(own);
    await expect(laylas.getByRole('heading', { name: 'Leave not found' })).toBeVisible();
    expect(await axeViolations(laylas)).toEqual([]);
    // The Leave tab is for those who approve: an Employee's leave is on their own page.
    await laylas.goto(`${staff}/leave`);
    await expect(laylas).toHaveURL(new RegExp(`${staff}$`));
    await expect(laylas.getByRole('heading', { name: 'Your leave' })).toBeVisible();
    await laylas.context().close();
  });

  test('the pages fit a phone in Arabic', async ({ page, browser, baseURL }) => {
    const origin = baseURL ?? '';
    const company = await companyWithTeam();
    const { monday, friday } = workingWeek(4);
    const laylas = await anotherBrowser(browser, origin, company.layla.email, company.slug);
    await sendLeave(laylas, origin, company.slug, vacation(monday, friday));
    await laylas.context().close();

    await withPreferences(page, { language: 'ar', theme: 'dark' });
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, origin, company.johan.email, company.slug);
    await page.goto(`${company.staff}/leave`);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    // Cards: the days are under the name, not beside it. Screen readers keep the table.
    const cells = listed(page, 'بانتظارك').first().getByRole('cell');
    const name = await cells.nth(0).boundingBox();
    const days = await cells.nth(1).boundingBox();
    expect(days?.y ?? 0).toBeGreaterThan(name?.y ?? 0);
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    await cells.getByRole('link').click();
    await expect(page.getByRole('heading', { level: 2, name: 'Layla Haddad' })).toBeVisible();
    await page.getByRole('button', { name: 'رفض' }).click();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    await page.goto(`${company.staff}/leave/new`);
    await page.getByLabel('اليوم الأول').fill(monday);
    await page.getByLabel('اليوم الأخير').fill(friday);
    await expect(page.getByText('أيام العمل: 5')).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
  });
});
