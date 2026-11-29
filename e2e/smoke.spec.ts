// Smoke test: the production build loads in a real browser with no errors or CSP violations, the
// API answers, and deep links fall back to the app.
import { expect, test } from './fixtures.ts';

test.describe('smoke', () => {
  test('the app loads, and the API is healthy', async ({ page, request }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    const health = await request.get('/api/health');
    expect(health.ok()).toBe(true);
    expect(await health.json()).toMatchObject({ status: 'ok' });
  });

  test('a client-side route falls back to the app', async ({ page }) => {
    await page.goto('/customers/42');
    await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
  });
});
