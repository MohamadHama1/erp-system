// Trying the demo in a real browser (SPEC-website §9, T24d):
// - the website leads to /demo, which says what it is and asks for Sweden or Germany;
// - starting it opens a company of the visitor's own, with no sign-up and no code, and a banner on
//   every page says when it's deleted;
// - what a demo can't do says so where someone tries it, and no email leaves;
// - signed out, or once it's over, the demo's own page says that, since nobody can sign in again;
// - the clean-up deletes it, and starting too many says the demo is busy;
// - it fits a phone in all four languages.
// axe-core passes on each page, and the shared fixture fails any CSP violation or console error.
// Each abuse case of §9.4 is tested on the server in src/server/modules/demo/demo.db.test.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { createDatabase } from '../src/server/db/client.ts';
import { companies } from '../src/server/db/schema/index.ts';
import { demoLifetimeMs } from '../src/shared/identity/demo.ts';
import { testAppLogin } from '../tests/setup/db.ts';
import { plainSpaces } from '../tests/setup/read-pdf.ts';
import { freshCompany, signIn } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';
import { mailpit } from './mailpit.ts';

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

const banner = (page: Page) => page.getByRole('complementary', { name: 'About this demo' });

/** Starts a demo from its page, and gives back its workspace address. */
async function startDemo(page: Page, country = 'Sweden'): Promise<string> {
  await page.goto('/demo');
  await page.getByRole('radio', { name: country }).check();
  await page.getByRole('button', { name: 'Start the demo' }).click();
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  const workspace = /^\/c\/(demo-[a-z0-9]{10})$/.exec(new URL(page.url()).pathname)?.[1];
  if (workspace === undefined) throw new Error(`not in a demo: ${page.url()}`);
  return workspace;
}

/** Two hours pass for one demo. */
async function letItEnd(workspace: string): Promise<void> {
  const handle = createDatabase(testAppLogin());
  try {
    await handle.db
      .update(companies)
      .set({ createdAt: new Date(Date.now() - demoLifetimeMs) })
      .where(eq(companies.slug, workspace));
  } finally {
    await handle.close();
  }
}

test.describe('trying the demo', () => {
  test('goes from the website into a company of one’s own', async ({ page }) => {
    await page.goto('/');
    await page.locator('#lobby').getByRole('link', { name: 'Try the demo' }).click();
    await expect(page).toHaveURL('/demo');
    await expect(page).toHaveTitle('Try the demo · ERP System');
    await expect(page.getByRole('heading', { level: 1, name: 'Try the demo' })).toBeVisible();
    await expect(page.getByText('Don’t enter real personal data.')).toBeVisible();
    await expect(page.getByText(/signed in to your own company/)).toBeHidden();
    expect(await axeViolations(page)).toEqual([]);

    const before = Date.now();
    await page.getByRole('radio', { name: 'Germany' }).check();
    await page.getByRole('button', { name: 'Start the demo' }).click();
    await expect(page).toHaveURL(/\/c\/demo-[a-z0-9]{10}$/, { timeout: 20_000 });
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    const text = plainSpaces(await banner(page).innerText());
    expect(text).toContain('Demo company. Everything here is fictional and is deleted at ');
    expect(text).toContain('Don’t enter real personal data.');
    const written = await page.evaluate(
      (times) =>
        times.map((at) => new Intl.DateTimeFormat('en', { timeStyle: 'short' }).format(at)),
      [before + demoLifetimeMs, Date.now() + demoLifetimeMs],
    );
    expect(written.some((time) => text.includes(plainSpaces(time)))).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    // The banner is on the pages of the account too, and no code is ever asked for.
    const home = new URL(page.url()).pathname;
    await page.goto(`${home}/settings/members`);
    await expect(page.getByText('Invite people to Bergmann Haustechnik GmbH')).toBeVisible();
    for (const path of ['/invoices', '/staff', '/settings/company', '/privacy']) {
      await page.goto(`${home}${path}`);
      await expect(page).toHaveURL(`${home}${path}`);
      await expect(banner(page)).toBeVisible();
    }
    await page.goto(`${home}/two-factor/setup`);
    await expect(page).toHaveURL(home);
  });

  test('says where the demo stops, and sends no email', async ({ page, request }) => {
    const workspace = await startDemo(page);
    await page.goto(`/c/${workspace}/settings/members`);
    await expect(page.getByText('so nobody can be invited to it')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send invitation' })).toBeHidden();
    await page.getByRole('button', { name: 'Role for Elin Sandberg: Employee' }).click();
    await page.getByRole('menuitemradio', { name: 'Manager' }).click();
    const stop = page.getByText('The demo stops here.');
    await expect(stop).toBeVisible();
    await expect(stop).toBeFocused();
    await expect(page.getByLabel('Code', { exact: true })).toBeHidden();
    expect(await axeViolations(page)).toEqual([]);

    // There's no two-step sign-in to change.
    await page.getByRole('button', { name: 'Account' }).click();
    await expect(page.getByRole('menuitem', { name: 'Privacy notice' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Two-step sign-in' })).toBeHidden();
    await page.keyboard.press('Escape');

    await page.goto(`/c/${workspace}/settings/company`);
    await page.getByRole('button', { name: 'Export all company data' }).click();
    await expect(page.getByText('The demo stops here.')).toBeVisible();

    const found = await request.get(`http://127.0.0.1:${mailpit.http}/api/v1/search`, {
      params: { query: 'to:"demo.invalid"' },
    });
    expect(((await found.json()) as { messages: unknown[] }).messages).toEqual([]);
  });

  test('ends the session of one’s own company, and says so first', async ({ page, baseURL }) => {
    const { slug, owner } = await freshCompany();
    await signIn(page, baseURL ?? '', owner.email, slug);
    await page.goto(`/c/${slug}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    // The browser remembers where someone signed in through the page (session-marker.ts).
    await page.evaluate((workspace) => localStorage.setItem('erp.signedIn', workspace), slug);
    await page.goto('/demo');
    await expect(page.getByText(/signed in to your own company/)).toBeVisible();
    await startDemo(page);
    await page.goto(`/c/${slug}`);
    await expect(page).toHaveURL(`/c/${slug}/login`);
  });

  test('once left or over, leads back to its own page', async ({ page, request }) => {
    const workspace = await startDemo(page);
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/demo');
    await expect(page.getByText('You’ve left the demo.')).toBeVisible();
    for (const path of ['', '/login']) {
      await page.goto(`/c/${workspace}${path}`);
      await expect(page).toHaveURL('/demo');
    }

    const second = await startDemo(page);
    await letItEnd(second);
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Tasks' })
      .click();
    await expect(page).toHaveURL('/demo');
    await expect(page.getByText('Your demo has ended.')).toBeVisible();

    // The job that deletes it, called as hPanel's cron does.
    const cleaned = await request.post('/api/jobs/demo-cleanup', {
      headers: { authorization: `Bearer ${process.env.E2E_JOBS_TOKEN ?? ''}` },
    });
    expect(cleaned.status()).toBe(200);
    expect((await request.get(`/api/c/${second}`)).status()).toBe(404);
    expect((await request.get(`/api/c/${workspace}`)).status()).toBe(200);
  });

  test('says when it’s busy', async ({ page }) => {
    await page.route('**/api/demo', (route) =>
      route.fulfill({
        status: 429,
        headers: { 'retry-after': '600' },
        json: { error: { code: 'RATE_LIMITED', message: 'x', requestId: 'x' } },
      }),
    );
    await page.goto('/demo');
    const start = page.getByRole('button', { name: 'Start the demo' });
    await start.click();
    await expect(page.getByRole('alert')).toHaveText(
      'The demo is busy. Try again in a few minutes.',
    );
    await expect(start).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
  });

  for (const [language, title, start] of [
    ['en', 'Try the demo', 'Start the demo'],
    ['sv', 'Prova demon', 'Starta demon'],
    ['de', 'Demo ausprobieren', 'Demo starten'],
    ['ar', 'جرّب العرض التجريبي', 'ابدأ العرض التجريبي'],
  ] as const) {
    test(`fits a phone in ${language}`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await withPreferences(page, { language });
      await page.goto('/demo');
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      // The website's own rule: German follows Germany's rules, the others Sweden's.
      await expect(page.getByRole('radio').nth(language === 'de' ? 1 : 0)).toBeChecked();
      expect(await fitsTheScreen(page)).toBe(true);
      await page.getByRole('button', { name: start }).click();
      await expect(page.getByRole('complementary')).toBeVisible({ timeout: 20_000 });
      expect(await fitsTheScreen(page)).toBe(true);
      expect(await axeViolations(page)).toEqual([]);
    });
  }
});
