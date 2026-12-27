// For the speed tests (SPEC-website §7, SPEC-platform §8.7): a first visit on a slow phone network,
// and what the browser says about it. Both are Chromium's own measurements, over its DevTools.
import type { Page } from '@playwright/test';

/** 150 ms latency, 1.6 Mbps down, a 4× slower CPU: Lighthouse's Slow 4G, for a phone. */
const slow4g = {
  latency: 150,
  downloadThroughput: (1.6e6 / 8) | 0,
  uploadThroughput: (750e3 / 8) | 0,
};

/** From now on the page is on Slow 4G, with nothing in its cache. */
export async function onSlow4g(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, ...slow4g });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

interface Watched {
  lcp?: { time: number; tag: string };
  cls?: number;
  content?: number;
}

/**
 * Notes the largest paint, how much the page jumps, and when something that matches `content` is
 * first there, from the next page load on.
 */
export async function watchPaints(page: Page, content = 'h1'): Promise<void> {
  await page.addInitScript((selector) => {
    const seen = window as Window & Watched;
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
    // The frame after the one it's in: by then it has been painted.
    const look = new MutationObserver(() => {
      if (document.querySelector(selector) === null) return;
      look.disconnect();
      requestAnimationFrame(() => setTimeout(() => (seen.content = performance.now())));
    });
    look.observe(document, { childList: true, subtree: true });
  }, content);
}

export async function paints(page: Page): Promise<Required<Watched>> {
  return page.evaluate(() => {
    const seen = window as Window & Watched;
    return {
      lcp: seen.lcp ?? { time: Infinity, tag: '' },
      cls: seen.cls ?? 0,
      content: seen.content ?? Infinity,
    };
  });
}
