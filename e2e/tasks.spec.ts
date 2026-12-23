// Tasks in a real browser (SPEC-tasks §4 to §6 and §15, T39):
// - an Owner creates, changes, finishes and deletes a task, and the list follows;
// - a Manager hands out a task, and the Employee hears of it in the bell, opens and finishes it;
// - an Employee's own tasks, and what they can't open;
// - the filters work together, live in the address, and are as they were left after a task;
// - a project's page has its tasks, asks before it's finished or archived with open ones, and can't
//   be deleted while it has any;
// - moving a task to another project keeps only someone who's on it;
// - nobody's change is overwritten, by the form or by a button on a page that's behind;
// - the pages fit a phone in Arabic and German, with one card per task.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own. The server's rules are tested in src/server/modules/tasks/
// and tests/tenancy.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import { freshCompany, freshPerson, giveTasks, signIn, switchOff } from './accounts.ts';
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

/** The titles on the list, top to bottom. */
const listed = (page: Page) => page.getByRole('table').getByRole('link');

/** One of the three buttons that say where a task stands. */
const status = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Status' }).getByRole('button', { name });

/** Creates a project through its form, and ends on its page. */
async function createProject(
  page: Page,
  slug: string,
  name: string,
  members: string[],
): Promise<string> {
  await page.goto(`/c/${slug}/projects/new`);
  await page.getByLabel('Name').fill(name);
  for (const member of members) await page.getByRole('checkbox', { name: member }).check();
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByText(`${name} is created.`)).toBeVisible();
  return page.url();
}

/** Someone else's browser, signed in. */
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

test.describe('tasks', () => {
  test('an Owner creates, changes, finishes, reopens and deletes a task', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await freshPerson({ workspace: company.slug, name: 'Noah Berg' });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const home = `/c/${company.slug}/tasks`;
    await page.goto(home);
    await expect(page).toHaveTitle('Tasks · ERP System');
    await expect(page.getByRole('heading', { name: 'Nothing on your list' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // Create: everything that's wrong shows at once, and the first wrong field has the focus.
    await page.getByRole('link', { name: 'New task' }).click();
    await expect(page).toHaveURL(`${home}/new`);
    await expect(page).toHaveTitle('New task · ERP System');
    const title = page.getByLabel('Title');
    const description = page.getByLabel('Description');
    const due = page.getByLabel('Due date');
    for (const field of [title, description]) {
      await expect(field).toHaveAccessibleDescription(
        'Whoever has the task, and every Owner and Manager, can read this. Leave out health and other private details.',
      );
    }
    await description.fill('å'.repeat(5050));
    await due.fill('1999-12-31');
    await page.getByRole('button', { name: 'Create task' }).click();
    await expect(title).toBeFocused();
    await expect(title).toHaveAccessibleDescription(/Enter a title\./);
    await expect(description).toHaveAccessibleDescription(
      /holds 5,000 characters, and this one has 5,050/,
    );
    await expect(due).toHaveAccessibleDescription(/between 2000 and 2099/);
    expect(await axeViolations(page)).toEqual([]);

    await title.fill('Fix the boiler');
    await description.fill('The one in the cellar.\nBring the long ladder.');
    await due.fill('2020-02-03');
    await page.getByLabel('Assigned to').selectOption({ label: 'Noah Berg' });
    await page.getByLabel('Priority').selectOption('Urgent');
    await page.getByRole('button', { name: 'Create task' }).click();

    // Its page.
    await expect(page).toHaveURL(new RegExp(`${home}/[0-9a-f-]{36}$`));
    const its = page.url();
    await expect(page).toHaveTitle('Fix the boiler · ERP System');
    await expect(page.getByText('Fix the boiler is created.')).toBeVisible();
    await expect(page.getByText('The one in the cellar.')).toHaveText(
      'The one in the cellar.\nBring the long ladder.',
      { useInnerText: true },
    );
    await expect(page.getByRole('definition')).toHaveText([
      'Noah Berg',
      /^February 3, 2020\s*Overdue$/,
      'No project',
      'Urgent',
    ]);
    await expect(page.getByText(`Created by ${company.owner.name} on`)).toBeVisible();
    await expect(status(page, 'To do')).toHaveAttribute('aria-pressed', 'true');
    expect(await axeViolations(page)).toEqual([]);

    // Where it stands, in one click, and said aloud.
    await status(page, 'Done').click();
    await expect(status(page, 'Done')).toHaveAttribute('aria-pressed', 'true');
    await expect(status(page, 'To do')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
    await expect(page.getByText(/^Finished /)).toBeVisible();
    // A finished task isn't late.
    await expect(page.getByText('Overdue')).toHaveCount(0);
    await status(page, 'In progress').click();
    await expect(status(page, 'In progress')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/^Finished /)).toHaveCount(0);
    await expect(page.getByText('Overdue')).toBeVisible();
    await page.reload();
    await expect(status(page, 'In progress')).toHaveAttribute('aria-pressed', 'true');

    // Edit.
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page).toHaveTitle('Edit Fix the boiler · ERP System');
    await expect(page.getByLabel('Assigned to').locator('option:checked')).toHaveText('Noah Berg');
    await title.fill('Fix both boilers');
    await page.getByLabel('Assigned to').selectOption({ label: company.owner.name });
    await due.fill('');
    await page.getByLabel('Priority').selectOption('Low');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(page).toHaveURL(its);
    await expect(page.getByRole('definition')).toHaveText([
      company.owner.name,
      'No date',
      'No project',
      'Low',
    ]);

    // The list, which opens on the person's own.
    await page.getByRole('main').getByRole('link', { name: 'Tasks' }).click();
    await expect(page).toHaveURL(home);
    await expect(page.getByText('Tasks: 1')).toBeVisible();
    await expect(page.getByRole('columnheader')).toHaveText([
      'Task',
      'Assigned to',
      'Due date',
      'Priority',
      'Status',
    ]);
    await expect(page.getByRole('row').nth(1)).toContainText('In progress');
    expect(await axeViolations(page)).toEqual([]);
    await listed(page).click();

    // Delete, after a question that has the focus, and gives it back.
    const more = page.getByRole('button', { name: 'More actions for Fix both boilers' });
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    const question = page.getByRole('heading', { name: 'Delete Fix both boilers?' });
    await expect(question).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Keep it' }).click();
    await expect(question).toHaveCount(0);
    await expect(more).toBeFocused();
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete task' }).click();
    await expect(page).toHaveURL(home);
    await expect(page.getByText('Fix both boilers was deleted.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Nothing on your list' })).toBeVisible();
    await page.goto(its);
    await expect(page.getByRole('heading', { level: 2, name: 'Task not found' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });

  test('a Manager hands out a task, and the Employee hears of it and finishes it', async ({
    page,
    browser,
    baseURL,
  }) => {
    const company = await freshCompany();
    const asa = await freshPerson({
      workspace: company.slug,
      name: 'Åsa Lind',
      role: 'manager',
      twoFactor: true,
    });
    const noah = await freshPerson({ workspace: company.slug, name: 'Noah Berg', twoFactor: true });
    await signIn(page, baseURL ?? '', asa.email, company.slug);
    await createProject(page, company.slug, 'Heating', ['Noah Berg']);
    // From the project's page, the form starts in that project, and offers its people.
    await page.getByRole('link', { name: 'New task' }).click();
    await expect(page.getByLabel('Project').locator('option:checked')).toHaveText('Heating');
    await expect(page.getByLabel('Title')).toHaveAccessibleDescription(
      'Everyone on the project can read this. Leave out health and other private details.',
    );
    await expect(page.getByLabel('Assigned to').locator('option')).toHaveText([
      'Unassigned',
      'Åsa Lind',
      company.owner.name,
      'Noah Berg',
    ]);
    await page.getByLabel('Title').fill('Fix the boiler');
    await page.getByLabel('Assigned to').selectOption({ label: 'Noah Berg' });
    await page.getByRole('button', { name: 'Create task' }).click();
    await expect(page.getByText('Fix the boiler is created.')).toBeVisible();
    // Two that aren't his: one he can see, in his project, and one he can't.
    await giveTasks(company.slug, [
      { title: 'Order the parts', project: 'Heating', assignee: asa.email },
      { title: 'Plan the budget', assignee: asa.email },
    ]);

    const window = await windowOf(browser, baseURL, noah.email, company.slug);
    await window.goto(`/c/${company.slug}/dashboard`);
    await window.getByRole('button', { name: 'Notifications, 1 unread' }).click();
    await window
      .getByRole('menuitem', { name: /Åsa Lind gave you a task: Fix the boiler/ })
      .click();
    await expect(window.getByRole('heading', { level: 2, name: 'Fix the boiler' })).toBeVisible();
    // He can change it, and only whoever created it, an Owner or a Manager can delete it.
    await expect(window.getByRole('link', { name: 'Edit' })).toBeVisible();
    await expect(window.getByRole('button', { name: /^More actions/ })).toHaveCount(0);
    await status(window, 'Done').click();
    await expect(status(window, 'Done')).toHaveAttribute('aria-pressed', 'true');
    expect(await axeViolations(window)).toEqual([]);

    const home = `/c/${company.slug}/tasks`;
    await window.goto(home);
    await expect(window.getByRole('heading', { name: 'Nothing on your list' })).toBeVisible();
    await window.getByRole('button', { name: 'Show everyone’s open tasks' }).click();
    await expect(listed(window)).toHaveText(['Order the parts']);
    await expect(window).toHaveURL(`${home}?assignee=anyone`);

    // One without a project is always his own.
    await window.getByRole('link', { name: 'New task' }).click();
    const assignee = window.getByLabel('Assigned to');
    await expect(assignee.locator('option')).toHaveText(['Noah Berg']);
    await expect(assignee).toHaveAccessibleDescription(
      'Without a project, it’s always your own task.',
    );
    expect(await axeViolations(window)).toEqual([]);
    await window.getByLabel('Title').fill('Fill up the van');
    await window.getByRole('button', { name: 'Create task' }).click();
    await expect(window.getByText('Fill up the van is created.')).toBeVisible();
    // He created it, so he can delete it.
    await expect(window.getByRole('button', { name: /^More actions/ })).toBeVisible();

    // Finished in his window, so it's finished in hers.
    await page.reload();
    await expect(status(page, 'Done')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Last changed by Noah Berg on')).toBeVisible();
    // The Manager's page about a task he can't open isn't there for him.
    await page.goto(`${home}?assignee=anyone`);
    await page.getByRole('link', { name: 'Plan the budget' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Plan the budget' })).toBeVisible();
    await window.goto(page.url());
    await expect(window.getByRole('heading', { level: 2, name: 'Task not found' })).toBeVisible();
    await window.context().close();
  });

  test('the filters work together, and the list is as it was left after a task', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const noah = await freshPerson({ workspace: company.slug, name: 'Noah Berg' });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const heating = await createProject(page, company.slug, 'Heating', ['Noah Berg']);
    const me = company.owner.email;
    await giveTasks(company.slug, [
      { title: 'Mine, no date', assignee: me },
      { title: 'Mine, tomorrow', assignee: me, due: 1, project: 'Heating' },
      { title: 'Mine, late', assignee: me, due: -1 },
      { title: 'Mine, tomorrow and urgent', assignee: me, due: 1, priority: 'urgent' },
      { title: 'Mine, finished', assignee: me, status: 'done' },
      { title: 'Noah’s, late', assignee: noah.email, due: -3, project: 'Heating' },
      { title: 'Noah’s, later', assignee: noah.email, due: 20, status: 'in_progress' },
      { title: 'Nobody’s, today', due: 0, project: 'Heating' },
    ]);
    const home = `/c/${company.slug}/tasks`;
    await page.goto(home);
    // The soonest first, then the most pressing, and those without a date last (§6).
    await expect(listed(page)).toHaveText([
      'Mine, late',
      'Mine, tomorrow and urgent',
      'Mine, tomorrow',
      'Mine, no date',
    ]);
    const filters = page.getByRole('group', { name: 'Filters' });
    const assignee = filters.getByLabel('Assigned to');
    const project = filters.getByLabel('Project');
    await expect(assignee.locator('option')).toHaveText([
      'Me',
      'Anyone',
      'Unassigned',
      'Noah Berg',
    ]);

    await assignee.selectOption('Noah Berg');
    await expect(listed(page)).toHaveText(['Noah’s, late', 'Noah’s, later']);
    await filters.getByLabel('Due date').selectOption('Overdue');
    await expect(listed(page)).toHaveText(['Noah’s, late']);
    await assignee.selectOption('Anyone');
    await expect(listed(page)).toHaveText(['Noah’s, late', 'Mine, late']);
    await project.selectOption('Heating');
    await expect(listed(page)).toHaveText(['Noah’s, late']);
    await filters.getByLabel('Status').selectOption('In progress');
    await expect(page.getByRole('heading', { name: 'No tasks match' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    // Names and titles never go into the address (LOG-2): IDs and codes only.
    const { pathname } = new URL(heating);
    const query = new URL(page.url()).searchParams;
    expect(Object.fromEntries(query)).toEqual({
      assignee: 'anyone',
      project: pathname.split('/').at(-1),
      status: 'in_progress',
      due: 'overdue',
    });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'No tasks match' })).toBeVisible();
    await expect(project.locator('option:checked')).toHaveText('Heating');

    // To a task and back again, by the back button and by the page's own link: the list is as it was
    // left.
    await project.selectOption('Any project');
    await filters.getByLabel('Status').selectOption('All open');
    await expect(listed(page)).toHaveText(['Noah’s, late', 'Mine, late']);
    for (const goBack of [
      () => page.goBack(),
      () => page.getByRole('main').getByRole('link', { name: 'Tasks' }).click(),
    ]) {
      await page.getByRole('link', { name: 'Mine, late' }).click();
      await expect(page.getByRole('heading', { level: 2, name: 'Mine, late' })).toBeVisible();
      await goBack();
      await expect(page).toHaveURL(`${home}?assignee=anyone&due=overdue`);
      await expect(listed(page)).toHaveText(['Noah’s, late', 'Mine, late']);
    }

    await filters.getByLabel('Due date').selectOption('Next 7 days');
    await expect(listed(page)).toHaveText([
      'Nobody’s, today',
      'Mine, tomorrow and urgent',
      'Mine, tomorrow',
    ]);
    await assignee.selectOption('Unassigned');
    await expect(listed(page)).toHaveText(['Nobody’s, today']);
    await filters.getByLabel('Due date').selectOption('Overdue');
    await page.getByRole('button', { name: 'Clear the filters' }).click();
    await expect(page).toHaveURL(home);
    await expect(listed(page)).toHaveCount(4);
    await filters.getByLabel('Status').selectOption('Done');
    await expect(listed(page)).toHaveText(['Mine, finished']);
    await expect(page.getByRole('row').nth(1)).toContainText(/Finished [A-Z][a-z]{2} \d/);

    // Someone switched off keeps their tasks, and is still there to look for, marked.
    await switchOff(noah.email);
    await page.goto(home);
    await assignee.selectOption('Noah Berg (switched off)');
    await expect(listed(page)).toHaveCount(2);
    await expect(page.getByRole('row').nth(1)).toContainText('Switched off');
  });

  test('a project’s page has its tasks, and asks before they’re left behind', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    const noah = await freshPerson({ workspace: company.slug, name: 'Noah Berg' });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    const its = await createProject(page, company.slug, 'Heating', ['Noah Berg']);
    await expect(page.getByRole('heading', { name: 'No open tasks' })).toBeVisible();
    await giveTasks(company.slug, [
      { title: 'Fix the boiler', project: 'Heating', assignee: noah.email },
      { title: 'Order the parts', project: 'Heating', status: 'in_progress' },
      { title: 'Measure the cellar', project: 'Heating', assignee: noah.email, status: 'done' },
      { title: 'Elsewhere', assignee: noah.email },
    ]);
    await page.reload();
    // Everyone's here, not only one's own, and there's no project to choose.
    await expect(listed(page)).toHaveText(['Fix the boiler', 'Order the parts']);
    await expect(page.getByText('2 open, 3 in all')).toBeVisible();
    await expect(page.getByLabel('Project', { exact: true })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    // To a task and back to the project.
    await listed(page).first().click();
    await page.getByRole('link', { name: 'Back to the project' }).click();
    await expect(page).toHaveURL(its);

    // Taking someone off says whose tasks nobody will have.
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByRole('checkbox', { name: 'Noah Berg' }).uncheck();
    await expect(
      page.getByText('Open tasks that nobody will have once you save: 1.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(page.getByRole('row').nth(1)).toContainText('Unassigned');

    // It can't be deleted while it has tasks.
    const more = page.getByRole('button', { name: 'More actions for Heating' });
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.getByRole('heading', { name: 'Heating can’t be deleted' })).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Keep it' }).click();
    await expect(more).toBeFocused();

    // Done, with open tasks in it: said first. It takes no new ones, and they can still change.
    const markDone = page.getByRole('button', { name: 'Mark as done' });
    await markDone.click();
    const question = page.getByRole('region', { name: 'Mark Heating as done?' });
    await expect(question.getByRole('heading')).toBeFocused();
    // The two answers are beside each other.
    const answers = await question
      .getByRole('button')
      .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));
    expect(answers).toHaveLength(2);
    expect(answers[1]).toBe(answers[0]);
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(question).toHaveCount(0);
    await expect(markDone).toBeFocused();
    await markDone.click();
    await expect(page.getByText('Open tasks in it: 2.')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await question.getByRole('button', { name: 'Mark as done' }).click();
    await expect(page.getByText('Heating is done.')).toBeFocused();
    await expect(page.getByRole('link', { name: 'New task' })).toHaveCount(0);
    await listed(page).first().click();
    await status(page, 'Done').click();
    await expect(status(page, 'Done')).toHaveAttribute('aria-pressed', 'true');
    await page.goto(its);
    await expect(listed(page)).toHaveText(['Order the parts']);

    // Archived, its tasks can only be read.
    await more.click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await expect(page.getByRole('heading', { name: 'Archive Heating?' })).toBeFocused();
    await page.getByRole('button', { name: 'Archive' }).click();
    await expect(page.getByText('Heating is archived')).toBeFocused();
    await listed(page).click();
    await expect(page.getByText('This task’s project is archived.')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Status' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    await page.goto(`${page.url()}/edit`);
    await expect(page.getByText('Restore the project first')).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await page.goto(`/c/${company.slug}/tasks?assignee=anyone`);
    await expect(listed(page)).toHaveText(['Elsewhere']);
  });

  test('moving a task to another project keeps only someone who’s on it', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany();
    await freshPerson({ workspace: company.slug, name: 'Noah Berg' });
    const sara = await freshPerson({ workspace: company.slug, name: 'Sara Ek' });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await createProject(page, company.slug, 'Heating', ['Noah Berg', 'Sara Ek']);
    await createProject(page, company.slug, 'Roof', ['Sara Ek']);
    await page.goto(`/c/${company.slug}/tasks/new`);
    const project = page.getByLabel('Project');
    const assignee = page.getByLabel('Assigned to');
    const chosen = assignee.locator('option:checked');
    await page.getByLabel('Title').fill('Seal the chimney');
    // Whoever is chosen while the project's people are still on their way stays chosen.
    let arrive = () => {};
    const held = new Promise<void>((resolve) => (arrive = resolve));
    await page.route('**/tasks/people?*', async (route) => {
      await held;
      await route.continue();
    });
    await project.selectOption('Heating');
    await assignee.selectOption('Sara Ek');
    const answered = page.waitForResponse('**/tasks/people?*');
    arrive();
    await answered;
    await page.unroute('**/tasks/people?*');
    await expect(assignee.locator('option')).toHaveCount(4);
    await expect(chosen).toHaveText('Sara Ek');
    await project.selectOption('Roof');
    await expect(assignee.locator('option')).toHaveText([
      'Unassigned',
      company.owner.name,
      'Sara Ek',
    ]);
    await expect(chosen).toHaveText('Sara Ek');
    await project.selectOption('Heating');
    await expect(assignee.locator('option')).toHaveCount(4);
    await assignee.selectOption('Noah Berg');
    await project.selectOption('Roof');
    await expect(
      page.getByText('Noah Berg isn’t on this project, so nobody has the task now.'),
    ).toBeVisible();
    await expect(chosen).toHaveText('Unassigned');

    // Someone who's switched off while the form is open can't be given it, and that's said.
    await assignee.selectOption('Sara Ek');
    await switchOff(sara.email);
    await page.getByRole('button', { name: 'Create task' }).click();
    await expect(assignee).toBeFocused();
    await expect(assignee).toHaveAccessibleDescription(/can’t be given the task any more/);
    await expect(assignee.locator('option')).toHaveText(['Unassigned', company.owner.name]);
    await expect(page.getByLabel('Title')).toHaveValue('Seal the chimney');
    expect(await axeViolations(page)).toEqual([]);

    // Leaving with something filled in asks first.
    await page.getByRole('link', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog', { name: 'Leave without saving?' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await page.getByRole('button', { name: 'Create task' }).click();
    await expect(page.getByText('Seal the chimney is created.')).toBeVisible();
    await expect(page.getByRole('definition').first()).toHaveText('Unassigned');
  });

  test('a change someone else made meanwhile is never overwritten', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await giveTasks(company.slug, [{ title: 'Fix the boiler', assignee: company.owner.email }]);
    await page.goto(`/c/${company.slug}/tasks`);
    await listed(page).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Fix the boiler' })).toBeVisible();
    const its = page.url();
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('Title').fill('Fix both boilers');

    // The same task in another window, saved first.
    const other = await page.context().newPage();
    await other.goto(`${its}/edit`);
    await other.getByLabel('Description').fill('The one in the cellar.');
    await other.getByRole('button', { name: 'Save' }).click();
    await expect(other.getByText('Saved.')).toBeVisible();

    await page.getByRole('button', { name: 'Save' }).click();
    const conflict = page.getByRole('alert');
    await expect(conflict).toContainText('Someone else changed this task');
    await expect(conflict).toBeFocused();
    await expect(page.getByLabel('Title')).toHaveValue('Fix both boilers');
    expect(await axeViolations(page)).toEqual([]);
    await conflict.getByRole('button', { name: 'Replace mine with the current version' }).click();
    await expect(page.getByLabel('Title')).toHaveValue('Fix the boiler');
    await expect(page.getByLabel('Description')).toHaveValue('The one in the cellar.');
    await page.getByLabel('Title').fill('Fix both boilers');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();

    // A page that's behind: finished there, so "In progress" here changes nothing and shows it.
    await other.goto(its);
    await status(other, 'Done').click();
    await expect(status(other, 'Done')).toHaveAttribute('aria-pressed', 'true');
    await status(page, 'In progress').click();
    await expect(page.getByRole('alert')).toContainText('Someone else changed this task');
    await expect(status(page, 'Done')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a long list has pages, and the back button turns them', async ({ page, baseURL }) => {
    const company = await freshCompany();
    const assignee = company.owner.email;
    await giveTasks(
      company.slug,
      Array.from({ length: 60 }, (_, i) => ({ title: `Task ${i + 1}`, assignee, due: i })),
    );
    await signIn(page, baseURL ?? '', assignee, company.slug);
    const home = `/c/${company.slug}/tasks`;
    await page.goto(home);
    const pages = page.getByRole('navigation', { name: 'Pages' });
    await expect(pages).toContainText('1–50 of 60');
    await pages.getByRole('button', { name: 'Next' }).click();
    await expect(page).toHaveURL(`${home}?page=2`);
    await expect(listed(page)).toHaveCount(10);
    await expect(page.getByRole('region', { name: 'Task list' })).toBeFocused();
    await page.goBack();
    await expect(listed(page)).toHaveCount(50);
    // A page past the end is the last one, and another filter starts at the first.
    await page.goto(`${home}?page=9`);
    await expect(page).toHaveURL(`${home}?page=2`);
    await expect(listed(page)).toHaveCount(10);
    await page.getByLabel('Due date').selectOption('Next 7 days');
    await expect(page).toHaveURL(`${home}?due=week`);
    await expect(listed(page)).toHaveCount(7);
  });

  for (const [language, width, words] of [
    [
      'ar',
      375,
      { add: 'مهمة جديدة', title: 'العنوان', create: 'إنشاء المهمة', missing: 'أدخل عنوانًا.' },
    ],
    [
      'de',
      360,
      {
        add: 'Neue Aufgabe',
        title: 'Titel',
        create: 'Aufgabe anlegen',
        missing: 'Geben Sie einen Titel ein.',
      },
    ],
  ] as const) {
    test(`the pages fit a phone (${language}), with one card per task`, async ({
      page,
      baseURL,
    }) => {
      await withPreferences(page, { language, theme: 'dark' });
      await page.setViewportSize({ width, height: 800 });
      const company = await freshCompany({ country: 'DE' });
      const person = await freshPerson({
        workspace: company.slug,
        name: 'Maximilian von Hohenstein-Rosenberg',
      });
      await giveTasks(company.slug, [
        { title: 'Heizung prüfen', assignee: person.email, due: -400, priority: 'urgent' },
      ]);
      await signIn(page, baseURL ?? '', company.owner.email, company.slug);
      const home = `/c/${company.slug}/tasks`;
      await page.goto(home);
      await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);

      await page.getByRole('link', { name: words.add }).click();
      await page.getByRole('button', { name: words.create }).click();
      await expect(page.getByText(words.missing)).toBeVisible();
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
      // One long word can't widen the page.
      await page.getByLabel(words.title).fill(`Klimaanlage-${'Donaudampfschifffahrt'.repeat(3)}`);
      await page.getByRole('button', { name: words.create }).click();
      await expect(page.getByRole('heading', { level: 2, name: /^Klimaanlage/ })).toBeVisible();
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);

      // Cards: whom it's for is under the title, and the two tags are beside each other.
      await page.goto(`${home}?assignee=anyone`);
      await expect(listed(page)).toHaveCount(2);
      const cells = page.getByRole('table').getByRole('row').nth(1).getByRole('cell');
      const box = async (cell: number) => {
        const found = await cells.nth(cell).boundingBox();
        if (found === null) throw new Error(`cell ${cell} isn’t shown`);
        return found;
      };
      expect((await box(1)).y).toBeGreaterThan((await box(0)).y);
      expect((await box(4)).y).toBeCloseTo((await box(3)).y, 0);
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
    });
  }
});
