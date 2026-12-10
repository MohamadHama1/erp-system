// Shared Playwright fixture: every test fails if the page throws, logs an error, or breaks the CSP
// (SPEC-platform §8.6). Tests import `test` and `expect` from here instead of @playwright/test.
import { test as base, expect } from '@playwright/test';
import { signIn } from './accounts.ts';

/** A stable, private IPv4 address per test, so each test gets its own rate-limit bucket. */
function clientAddressFor(testId: string): string {
  let hash = 0;
  for (const char of testId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `10.${(hash >>> 16) & 255}.${(hash >>> 8) & 255}.${(hash & 254) + 1}`;
}

/**
 * The browser logs every 4xx answer from the API as an error, even the ones the page expects and
 * shows a message for: no session yet, a wrong password, an unknown workspace. Those aren't faults.
 * Anything else, including a 5xx, still fails the test.
 */
function isHandledApiAnswer(message: import('@playwright/test').ConsoleMessage): boolean {
  if (
    !/^Failed to load resource: the server responded with a status of 4\d\d\b/.test(message.text())
  ) {
    return false;
  }
  try {
    return new URL(message.location().url).pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

export const test = base.extend<{
  browserErrors: string[];
  /** Signs this page's browser in to the demo workspace and returns its home address. */
  signedIn: (email?: string) => Promise<string>;
}>({
  // The e2e server trusts one proxy hop, as on Hostinger (TRUST_PROXY_HOPS=1). Each test arrives
  // from its own address, so the suite doesn't share one 100-a-minute limit (RATE-1); one test
  // stays well under it. Production behaviour is unchanged.
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, testInfo) => {
    await use({ ...extraHTTPHeaders, 'x-forwarded-for': clientAddressFor(testInfo.testId) });
  },
  browserErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          console.error(`CSP violation: ${event.violatedDirective} blocked ${event.blockedURI}`);
        });
      });
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error' && !isHandledApiAnswer(message)) {
          errors.push(message.text());
        }
      });
      await use(errors);
      expect(errors, 'page errors, console errors and CSP violations').toEqual([]);
    },
    { auto: true },
  ],
  signedIn: async ({ page, baseURL }, use) => {
    await use((email) => signIn(page, baseURL ?? '', email));
  },
});

export { expect };

/** Saves display preferences before the page loads, as a returning visitor would have them. */
export async function withPreferences(
  page: import('@playwright/test').Page,
  preferences: { design?: string; theme?: string; language?: string },
): Promise<void> {
  await page.addInitScript((saved) => {
    for (const [key, value] of Object.entries(saved)) {
      if (value) localStorage.setItem(`erp.${key}`, value);
    }
  }, preferences);
}
