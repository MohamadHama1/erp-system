// The truth tests (SPEC-website §5, §10.4): each fact on the page equals the jurisdiction module's
// output, for both countries, in all four languages. Expected values are read from the jurisdiction
// functions here directly, not through facts.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getJurisdiction } from '../../shared/jurisdiction/index.ts';
import type { CountryCode } from '../../shared/jurisdiction/types.ts';
import { languages } from '../lib/preferences.ts';
import { countryFacts, isoDay, minimumLine } from './facts.ts';
import { formatLocales, loadMessages, translator } from './i18n.ts';
import { demoCompanies } from './screens/demo.ts';

const countries: CountryCode[] = ['SE', 'DE'];
const cases = countries.flatMap((country) =>
  languages.map((language) => [country, language] as const),
);
const today = new Date(2026, 11, 16, 12);
const day = '2026-12-16';

/** The whole numbers in a text, with thousands separators removed. */
const numbersIn = (text: string) =>
  [...text.replace(/(\d)[\s.,\u00a0\u202f](?=\d{3}\b)/g, '$1').matchAll(/\d+/g)].map((m) =>
    Number(m[0]),
  );

describe.each(cases)('the facts for %s in %s', (country, language) => {
  const jurisdiction = getJurisdiction(country);

  async function facts() {
    const t = translator(await loadMessages(language));
    return { t, rows: countryFacts(country, t, formatLocales[language], today) };
  }

  it('are seven, each with a label and a value', async () => {
    const { rows } = await facts();
    expect(rows).toHaveLength(7);
    for (const row of rows) {
      expect(row.label.trim()).not.toBe('');
      expect(row.value.trim()).not.toBe('');
      expect(`${row.label} ${row.value}`).not.toMatch(/\{\{|fact\.|screen\./);
    }
  });

  it('give the VAT rates in force today, highest first', async () => {
    const { rows } = await facts();
    const expected = jurisdiction.vat
      .rates(day)
      .map((rate) => rate.basisPoints / 100)
      .filter((rate) => rate > 0)
      .sort((a, b) => b - a);
    expect(numbersIn(rows[0]?.value ?? '')).toEqual([...new Set(expected)]);
  });

  it('give the currency', async () => {
    const { rows } = await facts();
    expect(rows[1]?.value).toBe(jurisdiction.currency.code);
  });

  it('give the small-business exemption in force today', async () => {
    const { rows } = await facts();
    const limits = jurisdiction.vat.smallBusinessExemption.filter(
      (entry) => entry.validFrom <= day && (entry.validTo === undefined || day <= entry.validTo),
    );
    expect(limits).toHaveLength(1);
    const limit = limits[0]?.value;
    const expected =
      country === 'SE'
        ? [limit?.currentYearLimit]
        : [limit?.previousYearLimit, limit?.currentYearLimit];
    expect(numbersIn(rows[2]?.value ?? '')).toEqual(expected.map((minor) => (minor ?? 0) / 100));
  });

  it('give the number of fields a standard invoice from the demo company needs', async () => {
    const { rows } = await facts();
    const fields = jurisdiction.invoiceRules.fieldsFor({
      smallBusinessExempt: false,
      hasExemptLines: false,
      supplyDateDiffers: false,
      ...(country === 'SE' ? { fSkatt: true, aktiebolag: true } : { gmbh: true }),
    });
    expect(rows[3]?.value).toBe(String(fields.length));
  });

  it('give this year’s nationwide public holidays', async () => {
    const { rows } = await facts();
    const national = jurisdiction
      .holidays(2026)
      .filter((holiday) => holiday.scope === 'national' && holiday.kind === 'public-holiday');
    expect(numbersIn(rows[4]?.label ?? '')).toEqual([2026]);
    expect(numbersIn(rows[4]?.value ?? '')).toEqual([national.length]);
  });

  it('give the minimum leave on a five-day week, and how long books are kept', async () => {
    const { rows } = await facts();
    expect(numbersIn(rows[5]?.value ?? '')).toContain(jurisdiction.leave.minimumDays(5));
    expect(numbersIn(rows[6]?.value ?? '')).toEqual([jurisdiction.retention.years.books]);
  });

  it('give the same minimum in the staff copy', async () => {
    const { t } = await facts();
    const line = minimumLine(country, t);
    expect(numbersIn(line)).toContain(jurisdiction.leave.minimumDays(5));
    expect(line).toContain(t(`place.${country}`));
  });
});

describe('the facts, as the owner approved them on 2026-12-14', () => {
  it('match the known values for 2026', async () => {
    const t = translator(await loadMessages('en'));
    const values = (country: CountryCode) =>
      // Intl puts a no-break space between a currency code and its amount, and amounts are
      // wrapped in Unicode isolates for Arabic.
      countryFacts(country, t, 'en-GB', today).map((row) =>
        row.value.replace(/\u00a0/g, ' ').replace(/[\u2068\u2069]/g, ''),
      );
    expect(values('SE')).toEqual([
      '25% · 12% · 6%',
      'SEK',
      'Up to SEK 120,000 a year',
      '11',
      '13 nationwide',
      '25 days on a five-day week',
      '7 years',
    ]);
    expect(values('DE')).toEqual([
      '19% · 7%',
      'EUR',
      '€25,000 last year, €100,000 this year',
      '11',
      '9 nationwide',
      '20 days on a five-day week',
      '10 years',
    ]);
  });
});

describe('isoDay', () => {
  it('writes the local date', () => {
    expect(isoDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('the demo companies', () => {
  const seed = readFileSync(
    new URL('../../server/modules/identity/seed.ts', import.meta.url),
    'utf8',
  );

  it.each(countries)('in %s are the identity seed’s company and people', (country) => {
    const demo = demoCompanies[country];
    for (const name of [demo.company, demo.owner, demo.manager, demo.employee, demo.bookkeeper]) {
      expect(seed).toContain(`name: '${name}'`);
    }
  });
});
