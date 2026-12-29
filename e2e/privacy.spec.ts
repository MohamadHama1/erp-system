// Export and deletion in a real browser (SPEC-privacy §16, T28):
// - an Owner exports an employee's data (a code first), opens the ZIP's list of files, then reads
//   what's deleted, anonymised and kept, and deletes them; the members page says so once;
// - a Swedish Owner exports the whole company, ticks the box, types the address and deletes it,
//   landing on sign-in with "Ditt företag har raderats.", and the email says so;
// - the deletion page and the company's delete section fit a phone in Arabic.
// axe-core passes on each, and the shared fixture fails any CSP violation or console error.
// Each test has a company of its own. The server's rules (one transaction, every table, the
// reserved address, the limits, every role) are API-tested in src/server/modules/privacy/.
import AxeBuilder from '@axe-core/playwright';
import type { Download, Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { dayIn } from '../src/shared/days.ts';
import { unzip } from '../tests/fixtures/unzip.ts';
import { e2eCode, freshCompany, freshPerson, signIn } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';
import { latestEmailTo } from './mailpit.ts';

async function axeViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  return results.violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );
}

async function fitsTheScreen(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
}

/** The files in a downloaded ZIP, read with the test's own reader (CRCs checked). */
async function filesIn(download: Download): Promise<string[]> {
  const path = await download.path();
  return [...unzip(await readFile(path)).keys()];
}

/** The companies' own day, the same in Sweden and Germany: past midnight there, it's yesterday in UTC. */
const today = () => dayIn('Europe/Stockholm', new Date());

test.describe('export and deletion', () => {
  test('an Owner exports an employee’s data, then deletes them after reading what’s kept', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    const person = await freshPerson({ workspace: company.slug, twoFactor: true });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/settings/members`);

    // Export from the member's menu: a code first, then the ZIP.
    await page.getByRole('button', { name: `Actions for ${person.name}` }).click();
    await page.getByRole('menuitem', { name: 'Export their data' }).click();
    await expect(page.getByRole('heading', { level: 3, name: "Confirm it's you" })).toBeVisible();
    await page.getByLabel('Code from your authenticator app').fill(e2eCode());
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Confirm' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(
      new RegExp(`^erp-system-${company.slug}-member-[0-9a-f]{8}-${today()}\\.zip$`),
    );
    const files = await filesIn(download);
    expect(files).toEqual(
      expect.arrayContaining(['identity/members.csv', 'README.txt', 'manifest.json']),
    );
    await expect(page.getByText(`${person.name}’s data was downloaded.`)).toBeFocused();

    // The deletion page says what happens before anything does.
    await page.getByRole('button', { name: `Actions for ${person.name}` }).click();
    await page.getByRole('menuitem', { name: 'Delete permanently' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/c/${company.slug}/settings/members/[0-9a-f-]+/delete$`),
    );
    await expect(
      page.getByRole('heading', { level: 2, name: `Delete ${person.name} permanently` }),
    ).toBeVisible();
    const what = page.getByRole('region', { name: 'What happens to their data' });
    await expect(what.getByRole('heading', { level: 4 })).toHaveText([
      'Deleted',
      'Kept unchanged for now',
    ]);
    await expect(what.getByText('Account: name and email')).toBeVisible();
    // The export above is in the security log, about her: kept for 90 days.
    await expect(what.getByText('Security log entries')).toBeVisible();
    await expect(
      what.getByText(/^Until .+\. The security log keeps each entry for 90 days/),
    ).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // A typo is caught before anything is sent; the code from the export still counts.
    const confirm = page.getByRole('region', { name: 'Delete permanently' });
    const typed = confirm.getByLabel('Type their email to confirm');
    await typed.fill('someone@nordvik-lund.example');
    await confirm.getByRole('button', { name: `Delete ${person.name}` }).click();
    await expect(typed).toBeFocused();
    await expect(typed).toHaveAccessibleDescription(/That isn’t their email\./);
    expect(await axeViolations(page)).toEqual([]);
    await typed.fill(person.email);
    await confirm.getByRole('button', { name: `Delete ${person.name}` }).click();

    await expect(page).toHaveURL(`/c/${company.slug}/settings/members`);
    await expect(
      page.getByRole('status').filter({ hasText: `${person.name} was deleted.` }),
    ).toBeVisible();
    await expect(page.getByText(person.email)).toHaveCount(0);
    // Said once: a reload doesn't say it again.
    await page.reload();
    await expect(page.getByRole('heading', { level: 3, name: /^People/ })).toBeVisible();
    await expect(page.getByText(`${person.name} was deleted.`)).toHaveCount(0);
  });

  test('a Swedish Owner exports the whole company and deletes it, landing on sign-in', async ({
    page,
    baseURL,
  }) => {
    await withPreferences(page, { language: 'sv' });
    await page.setViewportSize({ width: 1440, height: 900 });
    const company = await freshCompany();
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/settings/company`);

    const remove = page.getByRole('region', { name: 'Radera företaget' });
    await expect(remove.getByRole('listitem')).toHaveCount(2);
    expect(await axeViolations(page)).toEqual([]);

    // Step 1: the export, after a code. Every Owner is emailed.
    await remove.getByRole('button', { name: 'Ladda ned exporten' }).click();
    await expect(
      remove.getByRole('heading', { level: 4, name: 'Bekräfta att det är du' }),
    ).toBeVisible();
    await remove.getByLabel('Kod från din autentiseringsapp').fill(e2eCode());
    const downloading = page.waitForEvent('download');
    await remove.getByRole('button', { name: 'Bekräfta', exact: true }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(`erp-system-${company.slug}-company-${today()}.zip`);
    expect(await filesIn(download)).toEqual(
      expect.arrayContaining(['identity/members.json', 'company/profile.json', 'README.txt']),
    );
    await expect(remove.getByText('Nedladdad.')).toBeVisible();
    expect(await latestEmailTo(page.request, company.owner.email)).toContain(
      `exported all of ${company.name}’s data`,
    );

    // Step 2: the box must be ticked, and the address typed as it is.
    const deleteButton = remove.getByRole('button', { name: `Radera ${company.name}` });
    await deleteButton.click();
    const tick = remove.getByLabel('Jag har laddat ned exporten, eller så behöver jag den inte.');
    await expect(tick).toBeFocused();
    await expect(remove.getByText('Kryssa i rutan för att fortsätta.')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await tick.check();
    const typed = remove.getByLabel('Skriv arbetsytans adress för att bekräfta');
    await typed.fill(`${company.slug}x`);
    await deleteButton.click();
    await expect(typed).toBeFocused();
    await typed.fill(company.slug);
    await deleteButton.click();

    // The company is gone, the Owner is on sign-in, and the email says so.
    // The address changes a moment before the page does, and the old page has two of these.
    await expect(page).toHaveURL('/login');
    await expect(
      page.getByRole('status').filter({ hasText: 'Ditt företag har raderats.' }),
    ).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await latestEmailTo(
      page.request,
      company.owner.email,
      `deleted ${company.name} from ERP System`,
    );
    expect((await page.request.get(`/api/c/${company.slug}`)).status()).toBe(404);
    // Signed out: the workspace sends the browser to sign in.
    await page.goto(`/c/${company.slug}/settings/company`);
    await expect(page).toHaveURL(new RegExp(`/c/${company.slug}/login`));
  });

  test('the deletion page and the delete section fit a phone in Arabic', async ({
    page,
    baseURL,
  }) => {
    await withPreferences(page, { language: 'ar' });
    await page.setViewportSize({ width: 375, height: 812 });
    const company = await freshCompany({ country: 'DE' });
    const person = await freshPerson({ workspace: company.slug });
    await signIn(page, baseURL ?? '', company.owner.email, company.slug);
    await page.goto(`/c/${company.slug}/settings/members`);

    await page.getByRole('button', { name: `إجراءات ${person.name}` }).click();
    await page.getByRole('menuitem', { name: 'حذف نهائي' }).click();
    await expect(
      page.getByRole('heading', { level: 2, name: `حذف ${person.name} نهائيًا` }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    await page.goto(`/c/${company.slug}/settings/company`);
    const remove = page.getByRole('region', { name: 'حذف هذه الشركة' });
    await remove.scrollIntoViewIfNeeded();
    await expect(remove).toBeVisible();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
  });
});
