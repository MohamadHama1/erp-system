// Smoke test: the production build loads in a real browser with no errors or CSP violations, the
// API answers, and deep links fall back to the app, which asks to sign in first (T19).
import { e2eWorkspace } from './accounts.ts';
import { expect, test } from './fixtures.ts';

test.describe('smoke', () => {
  test('the app loads, and the API is healthy', async ({ page, request }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    const health = await request.get('/api/health');
    expect(health.ok()).toBe(true);
    expect(await health.json()).toMatchObject({ status: 'ok' });
  });

  test('a deep link falls back to the app, which asks to sign in first', async ({ page }) => {
    await page.goto(`/c/${e2eWorkspace.slug}/customers/42`);
    await expect(page).toHaveURL(`/c/${e2eWorkspace.slug}/login`);
    await expect(
      page.getByRole('heading', { level: 1, name: `Sign in to ${e2eWorkspace.name}` }),
    ).toBeVisible();
  });

  test('signed in, a deep link opens its page', async ({ page, signedIn }) => {
    await page.goto(`${await signedIn()}/customers/42`);
    await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
    // 42 isn't a customer's ID: the page says so, inside the app.
    await expect(page.getByRole('heading', { level: 2, name: 'Customer not found' })).toBeVisible();
  });
});
