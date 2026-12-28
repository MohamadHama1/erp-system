// The first visit to a signed-in page on a slow phone network (SPEC-platform §8.7, SPEC-insights §7):
// how long until its content is there, and whether anything jumps. Like the website's, these measure
// time and run on their own (`pnpm test:performance`). Before T53 the tasks took 3.3 to 3.7 s.
import type { Page } from '@playwright/test';
import { todayAt } from '../src/server/modules/company/today.ts';
import { addDays } from '../src/shared/days.ts';
import {
  freshCompany,
  giveAppointments,
  giveCustomers,
  giveDetails,
  giveInvoices,
  giveTasks,
  signIn,
} from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';
import { onSlow4g, paints, watchPaints } from './slow-network.ts';

/** The middle one of three visits, so that one slow moment of the computer doesn't decide. */
const visits = 3;

/** How long until something that matches `content` is there, in ms, and the most a visit shifted. */
async function measure(page: Page, address: string, content: string) {
  await watchPaints(page, content);
  await onSlow4g(page);
  const seen: { content: number; cls: number }[] = [];
  for (let visit = 0; visit < visits; visit++) {
    await page.goto(address);
    await expect(page.locator(content).first()).toBeVisible({ timeout: 30_000 });
    // The menus and the font come after the content, and nothing may move for them.
    await expect(page.locator('.bell[data-state]')).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    seen.push(await paints(page));
  }
  return {
    content: seen.map((one) => one.content).sort((a, b) => a - b)[1] ?? Infinity,
    cls: Math.max(...seen.map((one) => one.cls)),
  };
}

for (const { width, height, language } of [
  { width: 390, height: 844, language: 'en' },
  { width: 1440, height: 900, language: 'ar' },
]) {
  for (const { name, path, content, limit } of [
    // app.md §12 asks for 2.5 s. Its data is what everyone sees first after signing in.
    { name: 'dashboard', path: '', content: '.dashboard-amount', limit: 2500 },
    {
      name: 'tasks',
      path: '/tasks',
      content: `main a[href*="/tasks/"]:not([href$="/new"])`,
      limit: 3000,
    },
  ]) {
    test(`shows the ${name} within ${limit / 1000} s and doesn't shift, at ${width} in ${language}`, async ({
      page,
      baseURL,
    }) => {
      test.setTimeout(90_000);
      const { slug, owner } = await freshCompany();
      await giveTasks(
        slug,
        Array.from({ length: 12 }, (_, i) => ({
          title: `Paint wall ${i + 1}`,
          due: i - 3,
          assignee: owner.email,
        })),
      );
      await giveDetails(slug);
      await giveCustomers(slug);
      const customer = 'Björkvikens Snickeri AB';
      await giveInvoices(slug, [
        { customer, reference: 'Late', price: 8000, status: 'issued', daysAgo: 40 },
        { customer, reference: 'Paid', price: 4000, status: 'issued', paidDaysAgo: 0 },
      ]);
      const today = todayAt('SE', new Date());
      await giveAppointments(
        slug,
        ['Fair in town', 'Bookkeeping', 'Paint shop'].map((title) => ({
          title,
          from: `${today}T00:00`,
          to: `${addDays(today, 1)}T00:00`,
          people: [owner.email],
          place: 'Hall 4',
        })),
      );
      await page.setViewportSize({ width, height });
      await withPreferences(page, { language });
      const home = await signIn(page, baseURL ?? '', owner.email, slug);
      const { content: shown, cls } = await measure(page, `${home}${path}`, content);
      console.log(
        `${name} at ${width} in ${language}: ${Math.round(shown)} ms, CLS ${cls.toFixed(4)}`,
      );
      expect(shown).toBeLessThanOrEqual(limit);
      expect(cls).toBeLessThanOrEqual(0.01);
    });
  }
}
