// The staff privacy notice in a real browser (SPEC-privacy §8.2 and §16, T29):
// - a Swedish company's employee opens it from the account menu in Swedish, then reads it in
//   English; no Owner's note for them;
// - a German company's Owner reads it in English first (the app is in English), sees the note and
//   what the company details are missing, switches to German, and after the federal state is set
//   the notice names that state's authority;
// - Arabic speakers read it in English, on a phone, with the switch mirrored;
// - its long Swedish and German words fit the narrowest phone, in every design;
// - someone invited reads it before joining, and comes back to the form as they left it.
// axe-core passes on each, and the shared fixture fails any CSP violation or console error.
// What the server sends, to whom and how often is API-tested in src/server/modules/privacy/.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { createDatabase } from '../src/server/db/client.ts';
import { companies, companyProfiles, invitations, users } from '../src/server/db/schema/index.ts';
import { newLinkToken } from '../src/server/modules/identity/tokens.ts';
import { testAppLogin } from '../tests/setup/db.ts';
import { freshCompany, freshPerson, signIn } from './accounts.ts';
import { expect, test, withPreferences } from './fixtures.ts';

const designs = ['soft', 'classic', 'violet', 'workspace', 'sky'];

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

async function companyId(slug: string): Promise<string> {
  const handle = createDatabase(testAppLogin());
  try {
    const [row] = await handle.db
      .select({ id: companies.id })
      .from(companies)
      .where(eq(companies.slug, slug));
    if (row === undefined) throw new Error(`no company ${slug}`);
    return row.id;
  } finally {
    await handle.close();
  }
}

/** The company details as its settings page saves them: only what the notice reads matters here. */
async function saveDetails(
  slug: string,
  details: {
    street?: string;
    postalCode?: string;
    city?: string;
    privacyContact?: string;
    state?: 'NW';
  },
): Promise<void> {
  const id = await companyId(slug);
  const handle = createDatabase(testAppLogin());
  try {
    const at = new Date();
    await handle.db
      .insert(companyProfiles)
      .values({
        id: randomUUID(),
        companyId: id,
        paymentTermsDays: 30,
        quoteNumbering: 'O-{YYYY}-{0001}',
        invoiceNumbering: 'F-{YYYY}-{0001}',
        smallBusinessExempt: false,
        fSkatt: false,
        directors: [],
        createdAt: at,
        updatedAt: at,
        ...details,
      })
      .onDuplicateKeyUpdate({ set: { ...details, updatedAt: at } });
  } finally {
    await handle.close();
  }
}

/** An invitation to the company, as the members page makes one, and the link the email carries. */
async function invitationLink(slug: string, inviterEmail: string): Promise<string> {
  const id = await companyId(slug);
  const handle = createDatabase(testAppLogin());
  try {
    const [inviter] = await handle.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, inviterEmail));
    const { token, hash } = newLinkToken();
    const at = new Date();
    await handle.db.insert(invitations).values({
      id: randomUUID(),
      companyId: id,
      email: `vera.${randomUUID().slice(0, 8)}@ljungby-maleri.example`,
      role: 'employee',
      tokenHash: hash,
      invitedBy: inviter?.id ?? null,
      language: 'en',
      expiresAt: new Date(at.getTime() + 7 * 24 * 60 * 60_000),
      createdAt: at,
    });
    return `/invite#${token}`;
  } finally {
    await handle.close();
  }
}

test.describe('the staff privacy notice', () => {
  test('a Swedish company’s employee reads it in Swedish, then in English', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany({ country: 'SE' });
    await saveDetails(company.slug, {
      street: 'Storgatan 8',
      postalCode: '341 30',
      city: 'Ljungby',
      privacyContact: 'integritet@ljungby-maleri.example',
    });
    const person = await freshPerson({ workspace: company.slug, twoFactor: true });
    await withPreferences(page, { language: 'sv' });
    await page.goto(await signIn(page, baseURL ?? '', person.email, company.slug));

    await page.getByRole('button', { name: 'Konto' }).click();
    await page.getByRole('menuitem', { name: 'Integritetsmeddelande' }).click();
    await expect(page).toHaveURL(`/c/${company.slug}/privacy`);
    const notice = page.getByRole('article');
    await expect(notice).toHaveAttribute('lang', 'sv');
    await expect(
      notice.getByRole('heading', {
        level: 1,
        name: /^Integritets\u00ad?meddelande för personalen$/,
      }),
    ).toBeVisible();
    await expect(page).toHaveTitle('Integritetsmeddelande · ERP System');
    await expect(notice.getByRole('heading', { level: 3 })).toHaveText([
      'Ditt konto',
      'Inloggning och säkerhet',
      'Dina anställningsuppgifter',
      'Din ledighet',
      'Aviseringar',
      'Anteckningar om kunder',
      'Dina projekt, uppgifter och kommentarer',
      'Offerter och fakturor du har arbetat med',
      'Dina bokningar',
      'Dina utgifter',
      'Företagsuppgifterna',
    ]);
    await expect(notice.locator('address').first()).toHaveText(
      `${company.name}Storgatan 8341 30 Ljungby`,
    );
    await expect(
      notice.getByRole('link', { name: 'integritet@ljungby-maleri.example' }),
    ).toHaveAttribute('href', 'mailto:integritet@ljungby-maleri.example');
    await expect(notice.getByText('Integritetsskyddsmyndigheten (IMY)')).toBeVisible();
    // An employee isn't told what the company details lack: that's the Owner's to fix.
    await expect(page.getByText('ERP System har skrivit det här')).toHaveCount(0);

    const languages = page.getByRole('group', { name: 'Meddelandets språk' });
    await expect(languages.getByRole('button', { name: 'Svenska' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await languages.getByRole('button', { name: 'English' }).click();
    await expect(notice).toHaveAttribute('lang', 'en');
    await expect(
      notice.getByRole('heading', { level: 1, name: 'Privacy notice for staff' }),
    ).toBeVisible();
    await expect(
      notice.getByRole('link', { name: /ERP System’s own privacy notice/ }),
    ).toHaveAttribute('href', '/legal/privacy?lang=en');
    expect(await axeViolations(page)).toEqual([]);

    await page.getByRole('link', { name: `Tillbaka till ${company.name}` }).click();
    await expect(page).toHaveURL(`/c/${company.slug}`);
  });

  test('a German company’s Owner sees what’s missing, reads it in German, and gets the state’s authority', async ({
    page,
    baseURL,
  }) => {
    const company = await freshCompany({ country: 'DE' });
    await page.goto(await signIn(page, baseURL ?? '', company.owner.email, company.slug));
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('menuitem', { name: 'Privacy notice' }).click();

    // The app is in English, so the notice opens in English.
    const notice = page.getByRole('article');
    await expect(
      notice.getByRole('heading', { level: 1, name: 'Privacy notice for staff' }),
    ).toBeVisible();
    const note = page.getByRole('complementary', { name: 'For Owners' });
    await expect(note).toContainText(
      'ERP System wrote this from your company’s details. Check it fits how your company works.',
    );
    await expect(note.getByRole('listitem')).toHaveText([
      'the company’s address',
      'who to ask about personal data, so the notice sends staff to an Owner',
      'the federal state, so the notice can name its data protection authority',
    ]);
    await expect(
      notice.getByText('The company hasn’t named a privacy contact yet. Ask one of its Owners.'),
    ).toBeVisible();
    await expect(
      notice.getByRole('link', { name: /Germany’s data protection authorities/ }),
    ).toHaveAttribute(
      'href',
      'https://www.datenschutzkonferenz-online.de/datenschutzaufsichtsbehoerden.html',
    );
    // A GmbH's directors are named on its business letters (§ 35a GmbHG).
    await expect(notice).toContainText('managing director');
    expect(await axeViolations(page)).toEqual([]);

    await page.getByRole('button', { name: 'Deutsch' }).click();
    await expect(notice).toHaveAttribute('lang', 'de');
    await expect(notice.getByRole('heading', { level: 1 })).toHaveText(
      'Datenschutz\u00adhinweise für Beschäftigte',
    );

    // Once the state is set, the notice names that state's authority, and the note stops asking.
    await saveDetails(company.slug, {
      street: 'Rheinuferstraße 3',
      postalCode: '40213',
      city: 'Düsseldorf',
      privacyContact: 'datenschutz@rheinblick-tischlerei.example',
      state: 'NW',
    });
    await page.reload();
    await expect(
      notice.getByRole('heading', { level: 1, name: 'Privacy notice for staff' }),
    ).toBeVisible();
    await expect(note.getByRole('listitem')).toHaveCount(0);
    await expect(notice.locator('address').last()).toContainText(
      'Landesbeauftragte für Datenschutz und Informationsfreiheit Nordrhein-Westfalen',
    );
    await expect(notice.getByRole('link', { name: /www\.ldi\.nrw\.de/ })).toHaveAttribute(
      'target',
      '_blank',
    );
  });

  test('Arabic speakers read it in English, and it fits a phone', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    const company = await freshCompany({ country: 'DE' });
    const person = await freshPerson({ workspace: company.slug, twoFactor: true });
    await withPreferences(page, { language: 'ar' });
    await signIn(page, baseURL ?? '', person.email, company.slug);
    await page.goto(`/c/${company.slug}/privacy`);

    const notice = page.getByRole('article');
    await expect(notice).toHaveAttribute('lang', 'en');
    await expect(notice).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('group', { name: 'لغة الإشعار' })).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    expect(await fitsTheScreen(page)).toBe(true);
    await page.getByRole('button', { name: 'Deutsch' }).click();
    expect(await fitsTheScreen(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
  });

  for (const [country, language, title] of [
    ['SE', 'sv', /^Integritets/],
    ['DE', 'de', /^Datenschutz/],
  ] as const) {
    test(`its long words fit 360 px in ${language}, in every design`, async ({ page, baseURL }) => {
      const company = await freshCompany({ country });
      await page.setViewportSize({ width: 360, height: 800 });
      await withPreferences(page, { language });
      await signIn(page, baseURL ?? '', company.owner.email, company.slug);
      await page.goto(`/c/${company.slug}/privacy`);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      for (const design of designs) {
        await page.evaluate((name) => (document.documentElement.dataset.design = name), design);
        expect([design, await fitsTheScreen(page)]).toEqual([design, true]);
      }
    });
  }

  test('someone invited reads it before joining, and comes back to the form as they left it', async ({
    page,
  }) => {
    const company = await freshCompany({ country: 'SE' });
    await saveDetails(company.slug, { privacyContact: 'integritet@ljungby-maleri.example' });
    await page.goto(await invitationLink(company.slug, company.owner.email));
    await expect(page).toHaveURL(/\/invite$/);
    await page.getByLabel('Your name').fill('Vera Holm');

    await expect(
      page.getByText(
        `Before you join, you can read how ${company.name} handles your personal data.`,
      ),
    ).toBeVisible();
    const read = page.getByRole('button', { name: 'Read the privacy notice' });
    await read.click();
    const title = page.getByRole('heading', { level: 1, name: 'Privacy notice for staff' });
    await expect(title).toBeFocused();
    await expect(page.getByRole('article')).toContainText(company.name);
    expect(await axeViolations(page)).toEqual([]);
    // Its links open beside the invitation, whose link is no longer in the address bar.
    await expect(
      page.getByRole('link', { name: /ERP System’s own privacy notice/ }),
    ).toHaveAttribute('target', '_blank');

    await page.getByRole('button', { name: 'Back to the invitation' }).first().click();
    await expect(read).toBeFocused();
    await expect(page.getByLabel('Your name')).toHaveValue('Vera Holm');
    await expect(
      page.getByRole('heading', { level: 1, name: `Join ${company.name}` }),
    ).toBeVisible();
  });
});
