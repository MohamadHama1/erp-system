// The bell in a real browser (SPEC-notifications §10, T26), with identity's "joined" event: an Owner
// invites someone who joins, and the count appears within one check; the list opens the item, one
// and all can be marked read, and the keyboard works; in English and Arabic, at 1440 and 375 px,
// with axe-core passing. Each test has a company of its own, so no other test's invitations touch
// its counts. The page's clock is installed, so a minute's check comes without waiting a minute.
// The server's rules (each person's own, passive polling, the access check) are API-tested in
// src/server/modules/notifications/notifications.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { e2ePassword, freshCompany, signIn } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';
import { latestEmailTo } from './mailpit.ts';

const linkPattern = /\/invite#([A-Za-z0-9_-]{43})/;
const minute = 60_000;

async function axeViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  return results.violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );
}

/** The list is a sheet across the bottom of a 375 × 812 screen, once it has slid up. */
async function expectSheet(menu: Locator): Promise<void> {
  await expect
    .poll(async () => {
      const box = await menu.boundingBox();
      return box === null ? null : [Math.round(box.width), Math.round(box.y + box.height)];
    })
    .toEqual([375, 812]);
}

/** Write requests from `request` carry the CSRF token and Origin, as the app's own do (SES-3). */
async function writeHeaders(request: APIRequestContext, origin: string) {
  const answer = await request.get('/api/csrf-token');
  const { token } = (await answer.json()) as { token: string };
  return { origin, 'x-csrf-token': token };
}

/**
 * The Owner (signed in on `page`) invites `name` as an Employee, and they join from their own
 * browser: `joiner`, a request context of its own, so the Owner's cookies stay the Owner's.
 */
async function inviteAndJoin(
  page: Page,
  joiner: APIRequestContext,
  { origin, workspace, name }: { origin: string; workspace: string; name: string },
): Promise<void> {
  const email = `${name.split(' ')[0]?.toLowerCase() ?? 'new'}.${Date.now()}@ljungby-maleri.example`;
  const invited = await page.request.post(`/api/c/${workspace}/invitations`, {
    headers: await writeHeaders(page.request, origin),
    data: { email, role: 'employee', language: 'en' },
  });
  expect(invited.status()).toBe(201);
  const token = linkPattern.exec(await latestEmailTo(page.request, email))?.[1] ?? '';
  const joined = await joiner.post('/api/invitations/accept', {
    headers: await writeHeaders(joiner, origin),
    data: { token, name, password: e2ePassword },
  });
  expect(joined.status()).toBe(201);
}

test.describe('the notification bell', () => {
  test('shows a newcomer within one check, opens it, and marks one and all as read', async ({
    page,
    baseURL,
    playwright,
    extraHTTPHeaders,
  }) => {
    const origin = baseURL ?? '';
    const company = await freshCompany();
    const joiner = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.install();
    await page.goto(await signIn(page, origin, company.owner.email, company.slug));
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    const bell = page.getByRole('button', { name: /^Notifications/ });
    await expect(bell).toHaveAccessibleName('Notifications');
    await expect(page.locator('.bell-badge')).toHaveCount(0);

    // Someone joins. The next check, a minute later, brings them, and says so once, politely.
    await inviteAndJoin(page, joiner, { origin, workspace: company.slug, name: 'Sofia Berg' });
    await page.clock.fastForward(minute);
    await expect(bell).toHaveAccessibleName('Notifications, 1 unread');
    await expect(page.locator('.bell-badge')).toHaveText('1');
    await expect(page.locator('.bell-announcement')).toHaveText('New notifications: 1');

    // The keyboard opens the list, moves through it, and Escape returns to the bell.
    await bell.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    const line = menu.getByRole('menuitem', { name: /Sofia Berg joined as Employee/ });
    await expect(line).toBeVisible();
    await expect(line).toContainText('Unread');
    // The page's clock ran a minute ahead of the server's to bring the check.
    await expect(line.locator('time')).toHaveText(/^(now|1 min\. ago)$/);
    expect(await axeViolations(page)).toEqual([]);
    await page.keyboard.press('ArrowDown');
    await expect(line).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(bell).toBeFocused();

    // Opening the line goes to the members page and marks it read.
    await bell.click();
    await line.click();
    await expect(page).toHaveURL(`/c/${company.slug}/settings/members`);
    await expect(bell).toHaveAccessibleName('Notifications');
    await expect(page.locator('.bell-badge')).toHaveCount(0);

    // Two more join: "Mark all as read" clears both, and the list stays open showing them read.
    await inviteAndJoin(page, joiner, { origin, workspace: company.slug, name: 'Ali Hassan' });
    await inviteAndJoin(page, joiner, { origin, workspace: company.slug, name: 'Nora Lund' });
    await page.clock.fastForward(minute);
    await expect(bell).toHaveAccessibleName('Notifications, 2 unread');
    await bell.click();
    await expect(menu.getByRole('menuitem')).toHaveCount(4); // mark all, and three lines
    await page.screenshot({ path: test.info().outputPath('bell-desktop-en.png') });
    await menu.getByRole('menuitem', { name: 'Mark all as read' }).click();
    await expect(menu).toBeVisible();
    await expect(menu.getByText('Unread')).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: 'Mark all as read' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(bell).toHaveAccessibleName('Notifications');
    await joiner.dispose();
  });

  test('works in Arabic on a phone, as a sheet from the bottom', async ({
    page,
    baseURL,
    playwright,
    extraHTTPHeaders,
  }) => {
    const origin = baseURL ?? '';
    const company = await freshCompany();
    const joiner = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders });
    await page.setViewportSize({ width: 375, height: 812 });
    await withPreferences(page, { language: 'ar' });
    const home = await signIn(page, origin, company.owner.email, company.slug);
    await inviteAndJoin(page, joiner, { origin, workspace: company.slug, name: 'Omar Said' });
    await page.goto(home);

    // The first check, as the page loads, brings it.
    const bell = page.getByRole('button', { name: 'الإشعارات، غير المقروءة: 1' });
    await bell.click();
    const menu = page.getByRole('menu');
    await expect(
      menu.getByRole('menuitem', { name: /انضمام Omar Said بدور الموظف/ }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    // A sheet across the bottom of the screen, once it has slid up.
    await expectSheet(menu);
    expect(await axeViolations(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('bell-phone-ar.png') });

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(bell).toBeFocused();
    await joiner.dispose();
  });

  test('sits under the bell in Arabic and German at 1440 px, and is a sheet in English at 375 px', async ({
    page,
    baseURL,
    playwright,
    extraHTTPHeaders,
  }) => {
    const origin = baseURL ?? '';
    const company = await freshCompany();
    const joiner = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders });
    const home = await signIn(page, origin, company.owner.email, company.slug);
    await inviteAndJoin(page, joiner, { origin, workspace: company.slug, name: 'Erik Holm' });

    await page.setViewportSize({ width: 1440, height: 900 });
    await withPreferences(page, { language: 'ar' });
    await page.goto(home);
    let bell = page.getByRole('button', { name: 'الإشعارات، غير المقروءة: 1' });
    await bell.click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: /Erik Holm/ })).toBeVisible();
    const bellBox = await bell.boundingBox();
    const menuBox = await menu.boundingBox();
    expect(menuBox?.y ?? 0).toBeGreaterThan((bellBox?.y ?? 0) + (bellBox?.height ?? 0));
    expect(menuBox?.width ?? 0).toBeLessThanOrEqual(400);
    expect(await axeViolations(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('bell-desktop-ar.png') });
    await page.keyboard.press('Escape');

    // German has the longest header: its button stays on one line (Checkpoint D).
    await withPreferences(page, { language: 'de' });
    await page.goto(home);
    await page.getByRole('button', { name: /^Benachrichtigungen/ }).click();
    const markAll = menu.getByRole('menuitem', { name: 'Alle als gelesen markieren' });
    await expect(markAll).toBeVisible();
    expect(
      await markAll.evaluate((button) => {
        const text = document.createRange();
        text.selectNodeContents(button);
        return text.getClientRects().length;
      }),
    ).toBe(1);
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 375, height: 812 });
    await withPreferences(page, { language: 'en' });
    await page.goto(home);
    bell = page.getByRole('button', { name: 'Notifications, 1 unread' });
    await bell.click();
    await expect(
      menu.getByRole('menuitem', { name: /Erik Holm joined as Employee/ }),
    ).toBeVisible();
    await expectSheet(menu);
    expect(await axeViolations(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('bell-phone-en.png') });
    await joiner.dispose();
  });
  test('hands over to the login page when a check finds the session ended', async ({
    page,
    baseURL,
  }) => {
    const origin = baseURL ?? '';
    const company = await freshCompany();
    await page.clock.install();
    const home = await signIn(page, origin, company.owner.email, company.slug);
    await page.goto(home);
    await expect(page.getByRole('button', { name: 'Notifications' })).toBeVisible();

    // The session ends on the server, as when it's signed out from another tab.
    const ended = await page.request.delete(`/api/c/${company.slug}/session`, {
      headers: await writeHeaders(page.request, origin),
    });
    expect(ended.status()).toBe(204);
    await page.clock.fastForward(minute);
    await expect(page).toHaveURL(`/c/${company.slug}/login`);
  });
});
