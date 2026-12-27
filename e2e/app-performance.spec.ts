// The first visit to a signed-in page on a slow phone network (SPEC-platform §8.7): how long until
// its content is there, and whether anything jumps. Like the website's, these measure time and run on
// their own (`pnpm test:performance`). Before T53 the tasks took 3.3 to 3.7 s.
import { freshCompany, giveTasks, signIn } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';
import { onSlow4g, paints, watchPaints } from './slow-network.ts';

/** The middle one of three visits, so that one slow moment of the computer doesn't decide. */
const visits = 3;

for (const { width, height, language } of [
  { width: 390, height: 844, language: 'en' },
  { width: 1440, height: 900, language: 'ar' },
]) {
  test(`shows the tasks within 3 s and doesn't shift, at ${width} in ${language}`, async ({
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
    await page.setViewportSize({ width, height });
    await withPreferences(page, { language });
    const home = await signIn(page, baseURL ?? '', owner.email, slug);
    const task = `main a[href*="/tasks/"]:not([href$="/new"])`;
    await watchPaints(page, task);
    await onSlow4g(page);

    const seen: { content: number; cls: number }[] = [];
    for (let visit = 0; visit < visits; visit++) {
      await page.goto(`${home}/tasks`);
      await expect(page.locator(task).first()).toBeVisible({ timeout: 30_000 });
      // The menus and the font come after the content, and nothing may move for them.
      await expect(page.locator('.bell[data-state]')).toBeVisible({ timeout: 30_000 });
      await page.waitForLoadState('networkidle');
      seen.push(await paints(page));
    }
    const content = seen.map((one) => one.content).sort((a, b) => a - b)[1] ?? Infinity;
    const cls = Math.max(...seen.map((one) => one.cls));
    console.log(
      `tasks at ${width} in ${language}: ${Math.round(content)} ms, CLS ${cls.toFixed(4)}`,
    );
    expect(content).toBeLessThanOrEqual(3000);
    expect(cls).toBeLessThanOrEqual(0.01);
  });
}
