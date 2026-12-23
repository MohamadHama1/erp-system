// Comments on a task in a real browser (SPEC-tasks §8, §9 and §15, T41):
// - an Owner and an Employee talk on a task: each hears of the other in the bell, which opens the
//   comments as they are now, also when the task was already open;
// - a comment is written, changed and deleted, is never cut off, and is never lost by accident;
// - an Owner deletes someone else's, can't rewrite it, and it's in the security log without its text;
// - the earlier ones load 20 at a time, above the ones that are there;
// - in an archived project they can only be read, also when it was archived meanwhile;
// - they fit a phone in Arabic and German.
// axe-core passes on each view, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own. The server's rules are tested in src/server/modules/tasks/
// and tests/tenancy.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Browser, Locator, Page } from '@playwright/test';
import { freshCompany, freshPerson, giveComments, giveTasks, signIn } from './accounts.ts';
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

/** The comments on a task's page, oldest first, and the buttons on each. */
const commentsOn = (page: Page) =>
  page.getByRole('region', { name: 'Comments' }).getByRole('listitem');
const editOf = (comment: Locator) =>
  comment.getByRole('button', { name: /^Edit the comment from / });
const deleteOf = (comment: Locator) =>
  comment.getByRole('button', { name: /^Delete the comment from / });

async function write(page: Page, body: string): Promise<void> {
  await page.getByLabel('New comment').fill(body);
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(commentsOn(page).getByText(body, { exact: true })).toBeVisible();
}

/** Opens a task from the list with everyone's. */
async function open(page: Page, slug: string, title: string): Promise<void> {
  await page.goto(`/c/${slug}/tasks?assignee=anyone`);
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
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

test.describe('comments', () => {
  test('two people talk on a task, and each hears of the other', async ({
    page,
    browser,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const { slug } = company;
    const noah = await freshPerson({ workspace: slug, name: 'Noah Berg', twoFactor: true });
    const title = 'Mät upp serveringen';
    await signIn(page, baseURL ?? '', company.owner.email, slug);
    await page.goto(`/c/${slug}/tasks/new`);
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Assigned to').selectOption({ label: noah.name });
    await page.getByRole('button', { name: 'Create task' }).click();
    await expect(page.getByText(/^No comments yet\./)).toBeVisible();
    await write(page, 'Ta med lasermätaren.');

    // Noah hears that he was given the task, and that there's a comment on it.
    const window = await windowOf(browser, baseURL, noah.email, slug);
    await window.goto(`/c/${slug}`);
    await window.getByRole('button', { name: 'Notifications, 2 unread' }).click();
    await window
      .getByRole('menuitem')
      .filter({ hasText: `${company.owner.name} commented on ${title}` })
      .click();
    await expect(window.getByRole('heading', { level: 2, name: title })).toBeVisible();
    await expect(commentsOn(window)).toHaveCount(1);
    await expect(commentsOn(window)).toContainText('Ta med lasermätaren.');
    await write(window, 'Den är på laddning.');
    await write(window, 'Jag tar den vid tio.');

    // The Owner still has the task open. The two answers are one line in the bell, and it brings
    // them here without touching what's half-written.
    await page.bringToFront();
    const field = page.getByLabel('New comment');
    await field.fill('Bra, och');
    await expect(commentsOn(page)).toHaveCount(1);
    await page.getByRole('button', { name: /^Notifications/ }).click();
    const line = `New comments on ${title}, the latest from ${noah.name}`;
    await expect(page.getByRole('menuitem').filter({ hasText: title })).toHaveCount(1);
    await page.getByRole('menuitem').filter({ hasText: line }).click();
    await expect(commentsOn(page)).toHaveCount(3);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(field).toHaveValue('Bra, och');
    await expect(commentsOn(page).nth(1)).toContainText('Den är på laddning.');
    await expect(commentsOn(page).last()).toContainText('Jag tar den vid tio.');
    await expect(commentsOn(page).last()).toContainText(noah.name);
    expect(await axeViolations(page)).toEqual([]);

    // What the other wrote meanwhile is in its place once one's own is there.
    await write(page, 'Bra, och rita in brunnen.');
    await window.bringToFront();
    await expect(commentsOn(window)).toHaveCount(3);
    await write(window, 'Klart!');
    await expect(commentsOn(window)).toHaveCount(5);
    await expect(commentsOn(window).nth(3)).toContainText('Bra, och rita in brunnen.');
    await expect(commentsOn(window).last()).toContainText('Klart!');
    await window.context().close();
  });

  test('a comment is written, changed and deleted, and never lost by accident', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await giveTasks(company.slug, [{ title: 'Ring Åsa' }]);
    await giveComments(company.slug, 'Ring Åsa', 2);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await open(page, company.slug, 'Ring Åsa');
    const comments = commentsOn(page);
    await expect(comments).toHaveCount(2);
    await expect(comments.first()).toContainText('Comment 1');
    await expect(comments.first()).toContainText('A former member');
    expect(await axeViolations(page)).toEqual([]);

    // Nothing written: said when it's sent, not before.
    const field = page.getByLabel('New comment');
    const add = page.getByRole('button', { name: 'Add comment' });
    await expect(field).toHaveAccessibleDescription(/^Whoever has the task, and every Owner/);
    await add.click();
    await expect(field).toBeFocused();
    await expect(field).toHaveAccessibleDescription(/Write something first\.$/);
    expect(await axeViolations(page)).toEqual([]);

    // Too long: nothing is cut, and it says by how much.
    await field.fill('å'.repeat(2050));
    await expect(field).toHaveAccessibleDescription(
      /A comment holds 2,000 characters, and this one has 2,050/,
    );
    await add.click();
    await expect(field).toHaveValue('å'.repeat(2050));
    await expect(comments).toHaveCount(2);

    // Line breaks stay, and an address in it is only text. It goes to the end, above the field.
    const text = 'Fråga om:\n– måtten\n– https://elsewhere.example/offer';
    await field.fill(text);
    await add.click();
    await expect(comments).toHaveCount(3);
    await expect(field).toHaveValue('');
    const mine = comments.last();
    await expect(mine.getByText('Fråga om:')).toHaveText(text, { useInnerText: true });
    await expect(mine.getByRole('link')).toHaveCount(0);
    await expect(mine).toContainText(company.owner.name);
    await expect(mine).not.toContainText('Edited');
    await expect(page.getByRole('status').filter({ hasText: 'Comment added.' })).toHaveCount(1);
    const at = async (one: Locator) => (await one.boundingBox())?.y ?? NaN;
    expect(await at(field)).toBeGreaterThan(await at(mine));

    // Change it. Both ways out give the focus back to the button.
    await editOf(mine).click();
    const change = page.getByLabel('Change the comment');
    await expect(change).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await mine.getByRole('button', { name: 'Cancel' }).click();
    await expect(editOf(mine)).toBeFocused();
    await editOf(mine).click();
    await change.fill('Åsa har svarat.');
    await mine.getByRole('button', { name: 'Save' }).click();
    await expect(mine).toContainText('Åsa har svarat.');
    await expect(mine).toContainText('Edited');
    await expect(editOf(mine)).toBeFocused();

    // Delete it, after a question.
    await deleteOf(mine).click();
    await expect(
      page.getByText('Delete this comment for everyone? That can’t be undone.'),
    ).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await mine.getByRole('button', { name: 'Cancel' }).click();
    await expect(deleteOf(mine)).toBeFocused();
    await deleteOf(mine).click();
    await mine.getByRole('button', { name: 'Delete comment' }).click();
    await expect(comments).toHaveCount(2);
    await expect(page.getByRole('heading', { level: 3, name: 'Comments' })).toBeFocused();
    await page.reload();
    await expect(comments).toHaveCount(2);

    // Leaving with half a comment asks first.
    await field.fill('Half a');
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.getByRole('dialog', { name: 'Leave without saving?' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(field).toHaveValue('Half a');
    // Deleting the whole task doesn't: there's nothing left to save it to.
    await page.getByRole('button', { name: 'More actions for Ring Åsa' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.getByText('It’s deleted for everyone, with its comments')).toBeVisible();
    await page.getByRole('button', { name: 'Delete task' }).click();
    await expect(page.getByText('Ring Åsa was deleted.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('an Owner deletes someone else’s comment, which the security log shows without its text', async ({
    page,
    browser,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const { slug } = company;
    const noah = await freshPerson({ workspace: slug, name: 'Noah Berg', twoFactor: true });
    await giveTasks(slug, [{ title: 'Räkna lagret', assignee: noah.email }]);
    const window = await windowOf(browser, baseURL, noah.email, slug);
    await window.goto(`/c/${slug}/tasks`);
    await window.getByRole('link', { name: 'Räkna lagret' }).click();
    await write(window, 'Olämpligt skämt');

    await signIn(page, baseURL ?? '', company.owner.email, slug);
    await open(page, slug, 'Räkna lagret');
    const theirs = commentsOn(page);
    await expect(theirs).toContainText('Olämpligt skämt');
    await expect(editOf(theirs)).toHaveCount(0);
    await deleteOf(theirs).click();
    await theirs.getByRole('button', { name: 'Delete comment' }).click();
    await expect(page.getByText(/^No comments yet\./)).toBeVisible();

    // Noah was just changing it. The text stays, also when another comment brings the list again,
    // which no longer has this one.
    await window.bringToFront();
    await editOf(commentsOn(window)).click();
    await window.getByLabel('Change the comment').fill('Ett bättre skämt');
    const again = window.waitForResponse(
      (response) =>
        response.url().endsWith('/comments') &&
        response.request().method() === 'GET' &&
        response.ok(),
    );
    await write(window, 'Räknat till 212');
    await (await again).finished();
    await expect(commentsOn(window)).toHaveCount(2);
    await expect(window.getByLabel('Change the comment')).toHaveValue('Ett bättre skämt');
    await window.getByRole('button', { name: 'Save' }).click();
    await expect(window.getByRole('alert')).toContainText('Someone deleted this comment');
    await expect(window.getByLabel('Change the comment')).toHaveValue('Ett bättre skämt');
    await window.context().close();

    await page.bringToFront();
    await page.goto(`/c/${slug}/settings/security-log`);
    const event = page
      .getByRole('listitem')
      .filter({ hasText: 'Someone else’s comment on a task deleted' });
    await expect(event).toHaveCount(1);
    await expect(event).toContainText('About Noah Berg');
    await expect(page.getByRole('main')).not.toContainText(/Olämpligt|bättre skämt/);
  });

  test('the earlier ones load 20 at a time, above the others', async ({ page, baseURL }) => {
    const company = await freshCompany();
    await giveTasks(company.slug, [{ title: 'Rita bänkarna' }]);
    await giveComments(company.slug, 'Rita bänkarna', 45);
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await open(page, company.slug, 'Rita bänkarna');
    const comments = commentsOn(page);
    await expect(comments).toHaveCount(20);
    await expect(comments.first()).toContainText('Comment 26');
    await expect(comments.last()).toContainText('Comment 45');
    const earlier = page.getByRole('button', { name: 'Show earlier' });
    await earlier.click();
    await expect(comments).toHaveCount(40);
    // The keyboard goes on from the top of the ones that are new.
    await expect(comments.first()).toBeFocused();
    await expect(comments.first()).toContainText('Comment 6');
    // One's own goes to the end, and the earlier ones stay.
    await write(page, 'Den senaste');
    await expect(comments).toHaveCount(41);
    await expect(comments.last()).toContainText('Den senaste');
    await earlier.click();
    await expect(comments).toHaveCount(46);
    await expect(comments.first()).toContainText('Comment 1');
    await expect(earlier).toHaveCount(0);
  });

  test('in an archived project they can only be read, and what was typed stays', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const { slug } = company;
    await signIn(page, baseURL ?? '', company.owner.email, slug);
    await page.goto(`/c/${slug}/projects/new`);
    await page.getByLabel('Name').fill('Uteservering');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByText('Uteservering is created.')).toBeVisible();
    const project = page.url();
    await giveTasks(slug, [{ title: 'Beställ ek', project: 'Uteservering' }]);
    await giveComments(slug, 'Beställ ek', 1);
    await open(page, slug, 'Beställ ek');
    const field = page.getByLabel('New comment');
    await expect(field).toHaveAccessibleDescription(/^Everyone on the project can read this\./);
    await field.fill('Åtta skivor.');

    // Archived in another tab.
    const other = await page.context().newPage();
    await other.goto(project);
    await other.getByRole('button', { name: 'More actions for Uteservering' }).click();
    await other.getByRole('menuitem', { name: 'Archive' }).click();
    // It still has an open task, so it asks first.
    await other.getByRole('button', { name: 'Archive' }).click();
    await expect(other.getByRole('button', { name: 'Restore' })).toBeVisible();
    await other.close();

    await page.bringToFront();
    await page.getByRole('button', { name: 'Add comment' }).click();
    await expect(page.getByRole('alert')).toContainText('Someone archived this project');
    await expect(field).toHaveValue('Åtta skivor.');
    await expect(commentsOn(page)).toHaveCount(1);
    await field.fill('');

    await page.reload();
    await expect(page.getByText('This task’s project is archived.')).toBeVisible();
    await expect(commentsOn(page)).toHaveCount(1);
    await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(0);
    await expect(commentsOn(page).getByRole('button')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  for (const [language, width, words] of [
    [
      'ar',
      375,
      {
        field: 'تعليق جديد',
        add: 'إضافة تعليق',
        earlier: 'عرض الأسبق',
        edit: /^تعديل التعليق/,
        remove: /^حذف التعليق المكتوب/,
        question: 'هل تريد حذف هذا التعليق لدى الجميع؟',
        required: 'اكتب شيئًا أولًا.',
      },
    ],
    [
      'de',
      360,
      {
        field: 'Neuer Kommentar',
        add: 'Kommentar hinzufügen',
        earlier: 'Frühere anzeigen',
        edit: /^Kommentar vom .* bearbeiten$/,
        remove: /^Kommentar vom .* löschen$/,
        question: 'Diesen Kommentar für alle löschen?',
        required: 'Schreiben Sie zuerst etwas.',
      },
    ],
  ] as const) {
    test(`they fit a phone (${language})`, async ({ page, baseURL }) => {
      await withPreferences(page, { language, theme: 'dark' });
      await page.setViewportSize({ width, height: 800 });
      const company = await freshCompany({ country: 'DE' });
      await giveTasks(company.slug, [{ title: 'Heizung prüfen' }]);
      await giveComments(company.slug, 'Heizung prüfen', 21);
      await signIn(page, baseURL ?? '', company.owner.email, company.slug);
      await page.goto(`/c/${company.slug}/tasks?assignee=anyone`);
      await page.getByRole('link', { name: 'Heizung prüfen' }).click();
      await expect(page.getByRole('button', { name: words.earlier })).toBeVisible();
      await page.getByRole('button', { name: words.add }).click();
      await expect(page.getByText(words.required)).toBeVisible();
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);

      // One long word can't widen the page, and the buttons stay beside the name.
      const field = page.getByLabel(words.field);
      await field.fill(`Klimaanlage-${'Donaudampfschifffahrt'.repeat(4)}\nHeute.`);
      await page.getByRole('button', { name: words.add }).click();
      const mine = page.getByRole('listitem').filter({ hasText: 'Klimaanlage-' });
      await expect(mine).toBeVisible();
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
      await mine.getByRole('button', { name: words.edit }).click();
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
      await mine.locator('form').getByRole('button').last().click();
      await mine.getByRole('button', { name: words.remove }).click();
      await expect(page.getByText(words.question)).toBeVisible();
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
    });
  }
});
