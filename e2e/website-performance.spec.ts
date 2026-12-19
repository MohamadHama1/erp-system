// The website's paint and layout shift on a slow phone network (SPEC-website §7). These measure
// time, so they run on their own, one at a time (the `performance` project, `pnpm test:performance`):
// beside the other browser tests they'd be measuring the competition for the CPU.
import { expect, test } from './fixtures.ts';

const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };

test.describe('the website on Slow 4G', () => {
  // SPEC-website §7: 150 ms latency, 1.6 Mbps down, a 4× slower CPU and a cold cache.
  const slow4g = {
    latency: 150,
    downloadThroughput: (1.6e6 / 8) | 0,
    uploadThroughput: (750e3 / 8) | 0,
  };

  for (const viewport of [phone, desktop]) {
    for (const language of ['en', 'ar']) {
      test(`shows the headline within 2.5 s and doesn't shift, at ${viewport.width} in ${language}`, async ({
        page,
      }) => {
        test.setTimeout(60_000);
        await page.setViewportSize(viewport);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        await cdp.send('Network.emulateNetworkConditions', { offline: false, ...slow4g });
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        await page.addInitScript(() => {
          const seen = window as Window & { lcp?: { time: number; tag: string }; cls?: number };
          seen.cls = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as (PerformanceEntry & {
              element?: Element | null;
            })[]) {
              seen.lcp = { time: entry.startTime, tag: entry.element?.tagName ?? '' };
            }
          }).observe({ type: 'largest-contentful-paint', buffered: true });
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as (PerformanceEntry & {
              value: number;
              hadRecentInput: boolean;
            })[]) {
              if (!entry.hadRecentInput) seen.cls = (seen.cls ?? 0) + entry.value;
            }
          }).observe({ type: 'layout-shift', buffered: true });
        });

        await page.goto(`/?lang=${language}`);
        // Wait for everything the page loads after the first paint: the facts, then the world.
        await expect(page.locator('[data-facts] dd')).toHaveCount(7, { timeout: 30_000 });
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1000);
        const { lcp, cls } = await page.evaluate(() => {
          const seen = window as Window & { lcp?: { time: number; tag: string }; cls?: number };
          return { lcp: seen.lcp, cls: seen.cls ?? 0 };
        });
        expect(lcp?.tag, 'the largest paint is the headline').toBe('H1');
        expect(lcp?.time ?? Infinity).toBeLessThanOrEqual(2500);
        expect(cls).toBeLessThanOrEqual(0.01);
        test.info().annotations.push({
          type: 'measured',
          description: `LCP ${Math.round(lcp?.time ?? 0)} ms, CLS ${cls.toFixed(4)}`,
        });
      });
    }
  }
});
