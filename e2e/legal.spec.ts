// The legal pages (SPEC-privacy §8.1, T29): three plain pages in four languages, with the website's
// header and footer, the contact address filled in by the server, and Arabic mirrored.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const pages = [
  { path: '/legal/privacy', title: 'Privacy notice', foot: 'Privacy', changed: '30 December 2026' },
  { path: '/legal/imprint', title: 'Imprint', foot: 'Imprint', changed: '21 December 2026' },
  { path: '/legal/terms', title: 'Terms of use', foot: 'Terms', changed: '21 December 2026' },
] as const;

const languages = ['en', 'sv', 'de', 'ar'] as const;

/** The e2e server's CONTACT_EMAIL (playwright.config.ts). */
const contactEmail = 'privacy@erp.test';

const ready = (page: Page) => expect(page.locator('html')).not.toHaveClass(/is-translating/);

for (const legal of pages) {
  test.describe(legal.path, () => {
    test('shows the page in English, with the contact address and its place in the footer', async ({
      page,
    }) => {
      await page.goto(legal.path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(legal.title);
      await expect(page).toHaveTitle(`${legal.title} · ERP System`);
      const email = page.getByRole('link', { name: contactEmail }).first();
      await expect(email).toHaveAttribute('href', `mailto:${contactEmail}`);
      await expect(page.getByText(legal.changed)).toBeVisible();
      await expect(page.getByText(/the English text applies/)).toBeVisible();
      const footer = page.getByRole('navigation', { name: 'Legal' });
      await expect(footer.getByRole('link', { name: legal.foot })).toHaveAttribute(
        'aria-current',
        'page',
      );
    });

    test('has no WCAG 2.2 AA problem an automatic check can find, in English or Arabic', async ({
      page,
    }) => {
      for (const language of ['en', 'ar']) {
        await page.goto(`${legal.path}?lang=${language}`);
        await ready(page);
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(
          results.violations.map((violation) => violation.id),
          language,
        ).toEqual([]);
      }
    });

    test('never scrolls sideways, from 320 pixels up, in every language', async ({ page }) => {
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        for (const language of languages) {
          await page.goto(`${legal.path}?lang=${language}`);
          await ready(page);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow, `${language} at ${width}`).toBe(0);
        }
      }
    });
  });
}

test.describe('the language', () => {
  test('changes from the menu, is remembered, and mirrors the page in Arabic', async ({ page }) => {
    await page.goto('/legal/terms');
    await page.getByRole('combobox', { name: 'Language' }).selectOption('de');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nutzungs\u00adbedingungen');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByText('21. Dezember 2026')).toBeVisible();
    await expect(page).toHaveTitle('Nutzungsbedingungen · ERP System');

    // Remembered on the next page, as the website and sign-in remember it.
    await page.goto('/legal/imprint');
    await ready(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Impressum');

    await page.getByRole('combobox', { name: 'Sprache' }).selectOption('ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('بيانات الناشر');
    // The address stays left to right inside the Arabic text.
    await expect(page.getByRole('link', { name: contactEmail })).toHaveAttribute('dir', 'ltr');
  });

  test('opens in the language the address asks for, without remembering it', async ({ page }) => {
    await page.goto('/legal/privacy?lang=sv');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Integritetspolicy');
    await page.goto('/legal/privacy');
    await ready(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy notice');
  });
});

test('opens from the website footer, and leads back to the website and to sign-in', async ({
  page,
}) => {
  await page.goto('/?calm');
  await page
    .getByRole('navigation', { name: 'Legal' })
    .getByRole('link', { name: 'Imprint' })
    .click();
  await expect(page).toHaveURL('/legal/imprint');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Imprint');

  await page.getByRole('link', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

  await page.goto('/legal/imprint');
  await page.getByRole('banner').getByRole('link', { name: 'ERP System' }).click();
  await expect(page).toHaveURL('/');
});

test('never sends a built page as it is, with its placeholder', async ({ request }) => {
  for (const path of ['/legal/privacy.html', '/legal/terms.html.br']) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
    expect(await response.text()).not.toContain('__CONTACT_EMAIL__');
  }
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('reads in English, with no language menu that could not work', async ({ page }) => {
    await page.goto('/legal/privacy');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your rights' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Language' })).toBeHidden();
  });
});
