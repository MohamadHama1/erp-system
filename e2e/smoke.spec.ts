// T04 smoke test: the production build loads in a real browser and reaches the API.
import { expect, test } from '@playwright/test';

test.describe('hello-world slice', () => {
  test('the app loads and shows the API health status', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'ERP System' })).toBeVisible();
    await expect(page.getByTestId('health')).toHaveText('ok');
    expect(errors).toEqual([]);
  });

  test('a client-side route falls back to the app', async ({ page }) => {
    await page.goto('/customers/42');
    await expect(page.getByTestId('health')).toHaveText('ok');
  });
});
