// The website's paint and layout shift on a slow phone network (SPEC-website §7). These measure
// time, so they run on their own, one at a time (the `performance` project, `pnpm test:performance`):
// beside the other browser tests they'd be measuring the competition for the CPU.
import { expect, test } from './fixtures.ts';
import { onSlow4g, paints, watchPaints } from './slow-network.ts';

const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };

test.describe('the website on Slow 4G', () => {
  for (const viewport of [phone, desktop]) {
    for (const language of ['en', 'ar']) {
      test(`shows the headline within 2.5 s and doesn't shift, at ${viewport.width} in ${language}`, async ({
        page,
      }) => {
        test.setTimeout(60_000);
        await page.setViewportSize(viewport);
        await onSlow4g(page);
        await watchPaints(page);

        await page.goto(`/?lang=${language}`);
        // Wait for everything the page loads after the first paint: the facts, then the world.
        await expect(page.locator('[data-facts] dd')).toHaveCount(7, { timeout: 30_000 });
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1000);
        const { lcp, cls } = await paints(page);
        expect(lcp.tag, 'the largest paint is the headline').toBe('H1');
        expect(lcp.time).toBeLessThanOrEqual(2500);
        expect(cls).toBeLessThanOrEqual(0.01);
        test.info().annotations.push({
          type: 'measured',
          description: `LCP ${Math.round(lcp.time)} ms, CLS ${cls.toFixed(4)}`,
        });
      });
    }
  }
});
