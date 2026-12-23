// The board of tasks in a real browser (SPEC-tasks §7 and §15, T40):
// - an Employee moves a task by dragging it, by keyboard and through its menu, and a screen reader
//   hears each step;
// - in Arabic the arrow keys follow the mirrored columns;
// - a finger holds a card to move it, and a swipe over the board moves none;
// - a card goes back, with a message, when the server refuses;
// - a long column shows more, and misses nobody after cards have left it;
// - the filters and the choice of a board live in the address, and a task leads back to it;
// - on a phone the columns are tabs, in Arabic and German;
// - an archived project's board can only be read, and with reduced motion nothing glides.
// axe-core passes on each, and the shared fixture fails any CSP violation or console error.
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { freshCompany, freshPerson, giveTasks, signIn } from './accounts.ts';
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

/** A column of the board, by its heading, such as "In progress". */
const column = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
/** The titles in it, top to bottom. */
const cards = (page: Page, name: string) => column(page, name).getByRole('link');
const card = (page: Page, title: string) =>
  page.locator('.board-card').filter({ has: page.getByRole('link', { name: title }) });

async function middleOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('it isn’t shown');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Drags with the mouse, in steps, as a hand would. */
async function drag(page: Page, from: Locator, to: { x: number; y: number }): Promise<void> {
  const start = await middleOf(from);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 10, start.y + 4, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
}

/** The card isn't in the air any more. */
const landed = (page: Page) => expect(page.locator('.board-carried')).toHaveCount(0);

/** What the board tells a screen reader while a card is carried. */
const heard = (page: Page) => page.locator('[id^="DndLiveRegion"]');

/** Picks up the card that has the focus. The board listens for the arrows from the next tick on. */
async function pickUp(page: Page): Promise<void> {
  const before = await heard(page).textContent();
  await page.keyboard.press('Space');
  await expect(heard(page)).not.toHaveText(before ?? '');
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
}

/** Waits for the server's answer to a move, so what follows starts from it. */
const saved = (page: Page) =>
  page.waitForResponse(
    (response) => response.url().endsWith('/status') && response.request().method() === 'POST',
  );

test.describe('the board', () => {
  test('an Employee moves a task by dragging, by keyboard and through its menu', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const noah = await freshPerson({
      workspace: company.slug,
      name: 'Noah Berg',
      role: 'employee',
      twoFactor: true,
    });
    await giveTasks(company.slug, [
      { title: 'Fix the boiler', assignee: noah.email, due: -2, priority: 'high' },
      { title: 'Order chairs', assignee: noah.email, due: 5 },
      { title: 'Draw the terrace', assignee: noah.email, status: 'in_progress', due: 1 },
      { title: 'Not theirs', assignee: company.owner.email },
    ]);
    await signIn(page, baseURL ?? '', noah.email, company.slug);
    await page.goto(`/c/${company.slug}/tasks`);
    await page.getByRole('button', { name: 'Board' }).click();
    await expect(page).toHaveURL(/\/tasks\?view=board$/);
    await expect(page.getByRole('button', { name: 'Board' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(cards(page, 'To do')).toHaveText(['Fix the boiler', 'Order chairs']);
    await expect(cards(page, 'In progress')).toHaveText(['Draw the terrace']);
    await expect(column(page, 'Done').getByText('No tasks here')).toBeVisible();
    await expect(page.getByText('Not theirs')).toHaveCount(0);
    await expect(card(page, 'Fix the boiler').getByText('Overdue')).toBeVisible();
    // The board has the status, so there's no filter for it.
    await expect(page.getByLabel('Status')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);

    // By dragging. It goes where the list would have it: after the one that's due sooner.
    let answer = saved(page);
    await drag(page, card(page, 'Order chairs'), await middleOf(column(page, 'In progress')));
    await expect(column(page, 'In progress')).toHaveAttribute('data-over', 'true');
    await expect(page.locator('.board-carried')).toContainText('Order chairs');
    await page.mouse.up();
    await expect(cards(page, 'In progress')).toHaveText(['Draw the terrace', 'Order chairs']);
    await expect(cards(page, 'To do')).toHaveText(['Fix the boiler']);
    expect((await answer).status()).toBe(200);
    await landed(page);
    await expect(column(page, 'In progress').getByText('Tasks: 2')).toHaveCount(1);
    // The focus goes with it, though its column is another one, and dropping it isn't a click on it.
    await expect(page.getByRole('link', { name: 'Order chairs' })).toBeFocused();
    await expect(page).toHaveURL(/view=board$/);
    await expect(heard(page)).toHaveText('Order chairs is now in In progress.');

    // Dropped back where it was, or beside or above the board, it stays, and nothing opens.
    const home = await middleOf(column(page, 'To do'));
    await drag(page, card(page, 'Fix the boiler'), { x: home.x, y: home.y + 60 });
    await page.mouse.up();
    await landed(page);
    await expect(heard(page)).toHaveText('Fix the boiler stays in To do.');
    const above = await middleOf(page.getByLabel('Due date'));
    for (const outside of [{ x: 40, y: home.y }, above]) {
      await drag(page, card(page, 'Fix the boiler'), outside);
      await expect(page.locator('[data-over]')).toHaveCount(0);
      await page.mouse.up();
      await landed(page);
      await expect(cards(page, 'To do')).toHaveText(['Fix the boiler']);
    }
    await expect(page).toHaveURL(/view=board$/);

    // By keyboard: Space, an arrow, Space. A screen reader hears how, and each step.
    const boiler = page.getByRole('link', { name: 'Fix the boiler' });
    await expect(boiler).toHaveAccessibleDescription(/press the space bar/);
    await boiler.focus();
    await pickUp(page);
    await expect(heard(page)).toHaveText('Fix the boiler is picked up. Column: To do.');
    await page.keyboard.press('ArrowRight');
    await expect(heard(page)).toHaveText('Fix the boiler is over In progress.');
    await expect(column(page, 'In progress')).toHaveAttribute('data-over', 'true');
    // Escape puts it back.
    await page.keyboard.press('Escape');
    await expect(heard(page)).toHaveText('Fix the boiler stays in To do.');
    await landed(page);
    await expect(cards(page, 'To do')).toHaveText(['Fix the boiler']);
    await expect(boiler).toBeFocused();
    // So does Tab, rather than leave the card in the air.
    await pickUp(page);
    await page.keyboard.press('Tab');
    await expect(heard(page)).toHaveText('Fix the boiler stays in To do.');
    await landed(page);
    await expect(boiler).toBeFocused();
    // Two columns on, and one too many changes nothing.
    await pickUp(page);
    for (const [key, now] of [
      ['ArrowRight', 'In progress'],
      ['ArrowRight', 'Done'],
    ] as const) {
      await page.keyboard.press(key);
      await expect(heard(page)).toHaveText(`Fix the boiler is over ${now}.`);
    }
    await page.keyboard.press('ArrowRight');
    await expect(column(page, 'Done')).toHaveAttribute('data-over', 'true');
    answer = saved(page);
    await page.keyboard.press('Space');
    await expect(cards(page, 'Done')).toHaveText(['Fix the boiler']);
    expect((await answer).status()).toBe(200);
    // Finished, it's not late any more, and the focus went with it.
    await expect(card(page, 'Fix the boiler').getByText('Overdue')).toHaveCount(0);
    await expect(card(page, 'Fix the boiler').getByText(/^Finished/)).toBeVisible();
    await expect(boiler).toBeFocused();
    await landed(page);

    // Through its menu, which goes with it.
    const menu = page.getByRole('button', { name: 'Move Fix the boiler' });
    await menu.click();
    await expect(page.getByText('Move to…')).toBeVisible();
    await expect(page.getByRole('menuitem')).toHaveText(['To do', 'In progress']);
    expect(await axeViolations(page)).toEqual([]);
    answer = saved(page);
    await page.getByRole('menuitem', { name: 'To do' }).click();
    await expect(cards(page, 'To do')).toHaveText(['Fix the boiler']);
    await expect(menu).toBeFocused();
    await expect(page.getByRole('status').getByText('Fix the boiler is now in To do.')).toHaveCount(
      1,
    );
    // Late again, says the server.
    expect((await answer).status()).toBe(200);
    await expect(card(page, 'Fix the boiler').getByText('Overdue')).toBeVisible();

    // It's all saved, and a click opens the task, which leads back to the board.
    await page.reload();
    await expect(cards(page, 'To do')).toHaveText(['Fix the boiler']);
    await expect(cards(page, 'In progress')).toHaveText(['Draw the terrace', 'Order chairs']);
    await card(page, 'Order chairs').click({ position: { x: 20, y: 60 } });
    await expect(page.getByRole('heading', { level: 2, name: 'Order chairs' })).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Tasks' }).click();
    await expect(page).toHaveURL(/\/tasks\?view=board$/);
    await expect(cards(page, 'To do')).toHaveText(['Fix the boiler']);
    // Enter opens it too.
    await boiler.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Fix the boiler' })).toBeVisible();
  });

  test('in Arabic the columns are mirrored, and the arrow keys with them', async ({
    page,
    baseURL,
  }) => {
    await withPreferences(page, { language: 'ar', theme: 'dark' });
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const me = company.owner.email;
    await giveTasks(company.slug, [{ title: 'Fix the boiler', assignee: me, due: 1 }]);
    await signIn(page, baseURL ?? '', me, company.slug);
    await page.goto(`/c/${company.slug}/tasks?view=board`);
    await expect(cards(page, 'للإنجاز')).toHaveText(['Fix the boiler']);
    const [first, second] = [
      await middleOf(column(page, 'للإنجاز')),
      await middleOf(column(page, 'قيد التنفيذ')),
    ];
    expect(second.x).toBeLessThan(first.x);
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    const boiler = page.getByRole('link', { name: 'Fix the boiler' });
    await boiler.focus();
    await pickUp(page);
    await page.keyboard.press('ArrowRight');
    await expect(column(page, 'للإنجاز')).toHaveAttribute('data-over', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(column(page, 'قيد التنفيذ')).toHaveAttribute('data-over', 'true');
    let answer = saved(page);
    await page.keyboard.press('Enter');
    await expect(cards(page, 'قيد التنفيذ')).toHaveText(['Fix the boiler']);
    expect((await answer).status()).toBe(200);
    await expect(boiler).toBeFocused();
    await landed(page);

    // And by dragging, to the column on the left.
    answer = saved(page);
    await drag(page, card(page, 'Fix the boiler'), await middleOf(column(page, 'منجزة')));
    await page.mouse.up();
    await expect(cards(page, 'منجزة')).toHaveText(['Fix the boiler']);
    expect((await answer).status()).toBe(200);
  });

  test('a finger holds a card to move it, and a swipe over the board moves none', async ({
    browser,
    baseURL,
  }) => {
    const company = await freshCompany();
    const me = company.owner.email;
    await giveTasks(company.slug, [
      { title: 'Fix the boiler', assignee: me, due: 0 },
      ...Array.from({ length: 12 }, (_, i) => ({ title: `Task ${i}`, assignee: me })),
    ]);
    const context = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      viewport: { width: 1024, height: 768 },
    });
    const page = await context.newPage();
    await signIn(page, baseURL ?? '', me, company.slug);
    await page.goto(`/c/${company.slug}/tasks?view=board`);
    await expect(cards(page, 'To do')).toHaveCount(13);
    const from = await middleOf(card(page, 'Fix the boiler'));
    const to = { x: (await middleOf(column(page, 'In progress'))).x, y: from.y };
    const devtools = await context.newCDPSession(page);
    const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
      devtools.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: at === undefined ? [] : [at],
      });

    // Up the page, starting on a card: it scrolls.
    const scrolled = () => page.evaluate(() => window.scrollY);
    await finger('touchStart', from);
    for (const y of [40, 90, 140, 190]) await finger('touchMove', { x: from.x, y: from.y - y });
    await expect.poll(scrolled).toBeGreaterThan(80);
    // Long after a held card would have been picked up.
    await page.waitForTimeout(400);
    await expect(page.locator('.board-carried')).toHaveCount(0);
    await finger('touchEnd');
    await expect(cards(page, 'To do')).toHaveCount(13);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(scrolled).toBe(0);

    // Held for a moment, the card follows the finger, and the page stays where it is.
    await finger('touchStart', from);
    await expect(page.locator('.board-carried')).toContainText('Fix the boiler');
    await finger('touchMove', { x: from.x + 60, y: from.y });
    await finger('touchMove', to);
    await expect(column(page, 'In progress')).toHaveAttribute('data-over', 'true');
    const answer = saved(page);
    await finger('touchEnd');
    await expect(cards(page, 'In progress')).toHaveText(['Fix the boiler']);
    expect((await answer).status()).toBe(200);
    expect(await scrolled()).toBe(0);
    await expect(page).toHaveURL(/view=board$/);
    await context.close();
  });

  test('a card goes back, and says why, when the server refuses', async ({
    page,
    baseURL,
    browserErrors,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const me = company.owner.email;
    await giveTasks(company.slug, [
      { title: 'Fix the boiler', assignee: me },
      { title: 'Order chairs', assignee: me },
    ]);
    await signIn(page, baseURL ?? '', me, company.slug);
    await page.goto(`/c/${company.slug}/tasks?view=board`);
    await expect(cards(page, 'To do')).toHaveCount(2);
    const moveTo = async (title: string, status: string) => {
      await page.getByRole('button', { name: `Move ${title}` }).click();
      await page.getByRole('menuitem', { name: status }).click();
    };
    const alert = page.getByRole('alert');

    // No connection: it's back in its place, with the focus, and can be tried again.
    const route = '**/api/c/*/tasks/*/status';
    await page.route(route, (request) => request.abort());
    await moveTo('Fix the boiler', 'Done');
    await expect(alert).toHaveText(
      'Fix the boiler couldn’t be moved, so it’s back where it was. Try again.',
    );
    await expect(cards(page, 'To do')).toHaveText(['Fix the boiler', 'Order chairs']);
    await expect(page.getByRole('button', { name: 'Move Fix the boiler' })).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);

    // Two moves in a row, with the first one lost: the second still ends where it should.
    let asked = 0;
    await page.unroute(route);
    await page.route(route, async (request) => {
      asked += 1;
      if (asked > 1) return request.continue();
      await new Promise((resolve) => setTimeout(resolve, 600));
      return request.abort();
    });
    await moveTo('Fix the boiler', 'In progress');
    await expect(alert).toHaveCount(0);
    await expect(cards(page, 'In progress')).toHaveText(['Fix the boiler']);
    const answer = page.waitForResponse((response) => response.url().endsWith('/status'));
    await moveTo('Fix the boiler', 'Done');
    expect((await answer).status()).toBe(200);
    expect(asked).toBe(2);
    await expect(cards(page, 'Done')).toHaveText(['Fix the boiler']);
    await expect(alert).toHaveCount(0);
    await page.unroute(route);
    // The two that were lost on purpose are reported as failed loads.
    expect(browserErrors.splice(0)).toHaveLength(2);

    // Someone else was first: the board shows what they made of it.
    const other = await page.context().newPage();
    await other.goto(`/c/${company.slug}/tasks`);
    await other.getByRole('link', { name: 'Order chairs' }).click();
    const theirs = other.getByRole('group', { name: 'Status' });
    await theirs.getByRole('button', { name: 'In progress' }).click();
    await expect(theirs.getByRole('button', { name: 'In progress' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // A window behind another one is slowed down by the browser.
    await page.bringToFront();
    await moveTo('Order chairs', 'Done');
    await expect(alert).toHaveText(
      'Someone else changed Order chairs in the meantime. The board shows how it is now.',
    );
    await expect(alert).toBeFocused();
    await expect(cards(page, 'In progress')).toHaveText(['Order chairs']);
    await expect(cards(page, 'Done')).toHaveText(['Fix the boiler']);

    // Or deleted it. The card is gone, so the message has the focus.
    await other.bringToFront();
    await other.getByRole('button', { name: 'More actions for Order chairs' }).click();
    await other.getByRole('menuitem', { name: 'Delete' }).click();
    await other.getByRole('button', { name: 'Delete task' }).click();
    await expect(other).toHaveURL(/\/tasks$/);
    await page.bringToFront();
    await moveTo('Order chairs', 'Done');
    await expect(alert).toContainText('Order chairs isn’t there any more');
    await expect(page.getByRole('link', { name: 'Order chairs' })).toHaveCount(0);
    await expect(alert).toBeFocused();
  });

  test('a long column shows more, and misses nobody', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const me = company.owner.email;
    const name = (i: number) => `Task ${String(i).padStart(3, '0')}`;
    await giveTasks(
      company.slug,
      Array.from({ length: 120 }, (_, i) => ({ title: name(i), assignee: me, due: i })),
    );
    await signIn(page, baseURL ?? '', me, company.slug);
    await page.goto(`/c/${company.slug}/tasks?view=board`);
    await expect(cards(page, 'To do')).toHaveCount(50);
    const toDo = column(page, 'To do');
    await expect(toDo.getByText('Tasks: 120')).toHaveCount(1);
    await expect(toDo.getByText('50 of 120')).toBeVisible();

    // Two of them leave, so the rest of the server's list is two places further up.
    for (const i of [0, 1]) {
      const answer = saved(page);
      await page.getByRole('button', { name: `Move ${name(i)}` }).click();
      await page.getByRole('menuitem', { name: 'In progress' }).click();
      expect((await answer).status()).toBe(200);
    }
    await expect(toDo.getByText('48 of 118')).toBeVisible();
    const more = page.getByRole('button', { name: 'Show more: To do' });
    await more.click();
    await expect(cards(page, 'To do')).toHaveCount(100);
    await expect(page.getByRole('link', { name: name(50) })).toBeFocused();
    await more.click();
    await expect(cards(page, 'To do')).toHaveText(
      Array.from({ length: 118 }, (_, i) => name(i + 2)),
    );
    await expect(more).toHaveCount(0);
    await expect(page.getByRole('link', { name: name(102) })).toBeFocused();
  });

  test('the filters and the board live in the address, and the board loads only when it’s opened', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const noah = await freshPerson({ workspace: company.slug, name: 'Noah Berg' });
    const me = company.owner.email;
    await giveTasks(company.slug, [
      { title: 'Fix the boiler', assignee: me, due: 0 },
      { title: 'Order chairs', assignee: noah.email },
      { title: 'Draw the terrace', assignee: noah.email, status: 'done' },
    ]);
    const boards: string[] = [];
    page.on('request', (request) => {
      if (/TaskBoard-[^/]+\.js$/.test(request.url())) boards.push(request.url());
    });
    await signIn(page, baseURL ?? '', me, company.slug);
    await page.goto(`/c/${company.slug}/tasks`);
    await expect(page.getByRole('table').getByRole('link')).toHaveText(['Fix the boiler']);
    expect(boards).toEqual([]);
    await page.getByRole('button', { name: 'Board' }).click();
    await expect(cards(page, 'To do')).toHaveText(['Fix the boiler']);
    expect(boards).toHaveLength(1);

    await page.getByLabel('Assigned to').selectOption({ label: 'Noah Berg' });
    await expect(cards(page, 'To do')).toHaveText(['Order chairs']);
    await expect(cards(page, 'Done')).toHaveText(['Draw the terrace']);
    await expect(page).toHaveURL(/assignee=[0-9a-f-]{36}&view=board$/);
    // The list has the same filters, with its own for the status.
    await page.getByRole('button', { name: 'List' }).click();
    await expect(page).not.toHaveURL(/view=/);
    await expect(page.getByRole('table').getByRole('link')).toHaveText(['Order chairs']);
    await expect(page.getByLabel('Status')).toBeVisible();
    await page.getByRole('button', { name: 'Board' }).click();
    await expect(cards(page, 'To do')).toHaveText(['Order chairs']);
    await page.getByLabel('Due date').selectOption({ label: 'Overdue' });
    await expect(page.getByRole('heading', { name: 'No tasks match' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    // Without its filters it's still a board.
    await page.getByRole('button', { name: 'Clear the filters' }).click();
    await expect(page).toHaveURL(/\/tasks\?view=board$/);
    await expect(cards(page, 'To do')).toHaveText(['Fix the boiler']);
  });

  test('a project has a board of its own, which is only read once it’s archived', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const me = company.owner.email;
    await signIn(page, baseURL ?? '', me, company.slug);
    await page.goto(`/c/${company.slug}/projects/new`);
    await page.getByLabel('Name').fill('Heating');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByText('Heating is created.')).toBeVisible();
    await giveTasks(company.slug, [
      { title: 'Fix the boiler', project: 'Heating' },
      { title: 'Order the parts', project: 'Heating', status: 'in_progress' },
      { title: 'Elsewhere' },
    ]);
    await page.reload();
    await page.getByRole('button', { name: 'Board' }).click();
    await expect(cards(page, 'To do')).toHaveText(['Fix the boiler']);
    await expect(cards(page, 'In progress')).toHaveText(['Order the parts']);
    await expect(page.getByRole('heading', { level: 4 })).toHaveText([
      'To do',
      'In progress',
      'Done',
    ]);
    await expect(page.getByText('2 open, 2 in all')).toBeVisible();
    const answer = saved(page);
    await drag(page, card(page, 'Fix the boiler'), await middleOf(column(page, 'Done')));
    await page.mouse.up();
    await expect(cards(page, 'Done')).toHaveText(['Fix the boiler']);
    expect((await answer).status()).toBe(200);
    // The page asks before a project with open tasks is finished, so it counts them again.
    await expect(page.getByText('1 open, 2 in all')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    // To a task, and back to the project's board.
    await page.getByRole('link', { name: 'Order the parts' }).click();
    await page.getByRole('link', { name: 'Back to the project' }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}\?view=board$/);
    await expect(cards(page, 'Done')).toHaveText(['Fix the boiler']);

    // Archived elsewhere while this board is open: the move is refused, and said why.
    const other = await page.context().newPage();
    await other.goto(page.url());
    await other.getByRole('button', { name: 'More actions for Heating' }).click();
    await other.getByRole('menuitem', { name: 'Archive' }).click();
    await other.getByRole('button', { name: 'Archive' }).click();
    await expect(other.getByText('Heating is archived')).toBeFocused();
    await page.bringToFront();
    await page.getByRole('button', { name: 'Move Order the parts' }).click();
    await page.getByRole('menuitem', { name: 'Done' }).click();
    await expect(page.getByRole('alert')).toHaveText(
      'Order the parts can only be read now, because its project is archived.',
    );
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(cards(page, 'In progress')).toHaveText(['Order the parts']);
    // From then on its board has no menus, and nothing to pick up.
    await expect(page.getByRole('button', { name: /^Move / })).toHaveCount(0);
    await page.reload();
    await expect(cards(page, 'In progress')).toHaveText(['Order the parts']);
    await expect(page.getByRole('button', { name: /^Move / })).toHaveCount(0);
    await drag(page, card(page, 'Order the parts'), await middleOf(column(page, 'To do')));
    await expect(page.locator('.board-carried')).toHaveCount(0);
    await page.mouse.up();
    expect(await axeViolations(page)).toEqual([]);
  });

  test('with reduced motion a card jumps to its place, and follows the mouse all the same', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const me = company.owner.email;
    await giveTasks(company.slug, [{ title: 'Fix the boiler', assignee: me }]);
    await signIn(page, baseURL ?? '', me, company.slug);
    const carried = page.locator('.board-carried');
    const glide = () => carried.evaluate((element) => getComputedStyle(element).transitionDuration);
    for (const [reducedMotion, duration] of [
      ['no-preference', '0.16s'],
      ['reduce', '0s'],
    ] as const) {
      await page.emulateMedia({ reducedMotion });
      await page.goto(`/c/${company.slug}/tasks?view=board`);
      await page.getByRole('link', { name: 'Fix the boiler' }).focus();
      await pickUp(page);
      await page.keyboard.press('ArrowRight');
      await expect(column(page, 'In progress')).toHaveAttribute('data-over', 'true');
      expect(await glide()).toBe(duration);
      await page.keyboard.press('Escape');
      await landed(page);
    }
    const to = await middleOf(column(page, 'Done'));
    await drag(page, card(page, 'Fix the boiler'), to);
    const at = await middleOf(carried);
    expect(Math.abs(at.x - to.x)).toBeLessThan(20);
    expect(await glide()).toBe('0s');
    await page.mouse.up();
    await expect(cards(page, 'Done')).toHaveText(['Fix the boiler']);
    await landed(page);
  });

  for (const { language, width, words } of [
    {
      language: 'ar',
      width: 375,
      words: {
        todo: 'للإنجاز',
        doing: 'قيد التنفيذ',
        done: 'منجزة',
        move: 'نقل',
        next: 'ArrowLeft',
      },
    },
    {
      language: 'de',
      width: 360,
      words: {
        todo: 'Zu erledigen',
        doing: 'In Arbeit',
        done: 'Erledigt',
        move: 'verschieben',
        next: 'ArrowRight',
      },
    },
  ] as const) {
    test(`on a phone the columns are tabs (${language})`, async ({ page, baseURL }) => {
      await withPreferences(page, { language, theme: 'dark' });
      await page.setViewportSize({ width, height: 800 });
      const company = await freshCompany({ country: 'DE' });
      const person = await freshPerson({
        workspace: company.slug,
        name: 'Maximilian von Hohenstein-Rosenberg',
      });
      await giveTasks(company.slug, [
        { title: 'Heizung prüfen', assignee: person.email, due: -400, priority: 'urgent' },
        { title: `Klimaanlage-${'Donaudampfschifffahrt'.repeat(3)}`, assignee: person.email },
        { title: 'Stühle bestellen', status: 'done' },
      ]);
      await signIn(page, baseURL ?? '', company.owner.email, company.slug);
      await page.goto(`/c/${company.slug}/tasks?assignee=anyone&view=board`);
      const tab = (name: string) => page.getByRole('tab', { name });
      const panel = page.getByRole('tabpanel');
      await expect(tab(words.todo)).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('tab')).toHaveText([
        `${words.todo} 2`,
        `${words.doing} 0`,
        `${words.done} 1`,
      ]);
      await expect(panel.getByRole('link')).toHaveCount(2);
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);

      // Moved through the menu, it's out of sight, so the phone says where it went.
      const answer = saved(page);
      await page.getByRole('button', { name: words.move }).first().click();
      await page.getByRole('menuitem', { name: words.done }).click();
      await expect(panel.getByRole('link')).toHaveCount(1);
      await expect(page.getByRole('status').filter({ hasText: 'Heizung prüfen' })).toBeInViewport();
      await expect(tab(words.done)).toHaveText(`${words.done} 2`);
      expect((await answer).status()).toBe(200);
      // The focus is on the next card, not lost with the one that went.
      await expect(page.getByRole('button', { name: words.move })).toBeFocused();
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);

      // The tabs turn with the arrow keys, as they're seen, and the address says which is open.
      await tab(words.todo).focus();
      await page.keyboard.press(words.next);
      await expect(tab(words.doing)).toBeFocused();
      await expect(tab(words.doing)).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press(words.next);
      await expect(panel.getByRole('link')).toHaveText(['Heizung prüfen', 'Stühle bestellen']);
      await expect(page).toHaveURL(/status=done&view=board$/);
      await page.reload();
      await expect(tab(words.done)).toHaveAttribute('aria-selected', 'true');
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
    });
  }
});
