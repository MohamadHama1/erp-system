// The country packs behind getJurisdiction (SPEC-jurisdiction §2–3).
import { describe, expect, it } from 'vitest';
import { germanStates } from './holidays.ts';
import { countryCodes, getJurisdiction } from './index.ts';
import type { IsoDate, Jurisdiction } from './types.ts';

/** The rates in force on a date, as `{ id: basisPoints }`. */
function ratesOn(pack: Jurisdiction, on: IsoDate) {
  return Object.fromEntries(pack.vat.rates(on).map((rate) => [rate.id, rate.basisPoints]));
}

describe('getJurisdiction', () => {
  it('has a pack for every country code, each under its own code', () => {
    expect(countryCodes).toEqual(['SE', 'DE']);
    for (const code of countryCodes) expect(getJurisdiction(code).code).toBe(code);
  });

  it('rejects an unknown country at compile time and at runtime', () => {
    // @ts-expect-error: 'FR' isn't a CountryCode.
    expect(() => getJurisdiction('FR')).toThrow(RangeError);
    // @ts-expect-error: nor is a name that every object inherits.
    expect(() => getJurisdiction('constructor')).toThrow(RangeError);
  });
});

describe('Sweden', () => {
  const se = getJurisdiction('SE');

  it('uses kronor with 2 decimals, on Stockholm time', () => {
    expect(se.currency).toEqual({ code: 'SEK', minorUnits: 2 });
    expect(se.timeZone).toBe('Europe/Stockholm');
  });

  it('has the same days off everywhere', () => {
    expect(se.holidaysByState).toBe(false);
    expect(se.municipalHolidays(null)).toEqual([]);
  });

  it('knows the first day a rate changes within a period of supply', () => {
    // Food went from 12% to 6% on 1 April 2026, and goes back on 1 January 2028.
    expect(se.vat.rateChange('food', '2026-03-31', '2026-04-01')).toBe('2026-04-01');
    expect(se.vat.rateChange('food', '2026-01-01', '2028-06-30')).toBe('2026-04-01');
    expect(se.vat.rateChange('food', '2027-12-01', '2028-01-31')).toBe('2028-01-01');
    // The last day before it, and the first one after it, belong to one rate.
    expect(se.vat.rateChange('food', '2026-03-01', '2026-03-31')).toBeUndefined();
    expect(se.vat.rateChange('food', '2026-04-01', '2026-04-30')).toBeUndefined();
    expect(se.vat.rateChange('standard', '2026-03-31', '2026-04-01')).toBeUndefined();
    expect(se.vat.rateChange('food', '2026-04-01', '2026-04-01')).toBeUndefined();
  });

  it('has 25%, 12%, 6% and 0%, with food at 6% for now', () => {
    expect(ratesOn(se, '2026-11-29')).toEqual({
      standard: 2500,
      reduced: 1200,
      'reduced-low': 600,
      food: 600,
      exempt: 0,
    });
  });

  it.each([
    ['2026-03-31', 1200],
    ['2026-04-01', 600],
    ['2027-12-31', 600],
    ['2028-01-01', 1200],
  ] as const)('charges food on %s at %i basis points', (on, basisPoints) => {
    expect(se.vat.rate('food', on)).toEqual({ id: 'food', basisPoints });
  });

  it('starts on 2023-07-01, when ML (2023:200) took effect', () => {
    expect(se.vat.rates('2023-06-30')).toEqual([]);
    expect(se.vat.rate('standard', '2023-07-01')).toEqual({ id: 'standard', basisPoints: 2500 });
  });

  it('exempts turnover up to SEK 120,000, this year and in each of the two before', () => {
    expect(se.vat.smallBusinessExemption.map((entry) => [entry.validFrom, entry.value])).toEqual([
      [
        '2025-01-01',
        { currentYearLimit: 12_000_000, previousYearLimit: 12_000_000, previousYears: 2 },
      ],
    ]);
  });

  it('checks the organisationsnummer, the momsregistreringsnummer, Bankgiro and Plusgiro', () => {
    expect(se.validators.taxNumber('2021005448')).toEqual({ ok: true, normalized: '202100-5448' });
    expect(se.validators.vatNumber('SE202100544801')).toMatchObject({ ok: true });
    expect(se.validators.bankgiro?.('9912346')).toEqual({ ok: true, normalized: '991-2346' });
    expect(se.validators.plusgiro?.('1234566')).toEqual({ ok: true, normalized: '123456-6' });
  });

  it('writes postal codes as 123 45', () => {
    expect(se.validators.postalCode('11122')).toEqual({ ok: true, normalized: '111 22' });
  });

  it('numbers quotes O-2027-0001 and invoices F-2027-0001 by default', () => {
    expect(se.numbering).toEqual({ quote: 'O-{YYYY}-{0001}', invoice: 'F-{YYYY}-{0001}' });
  });

  it('keeps every record for 7 years (BFL 7 kap. 2 §)', () => {
    expect(se.retention.years).toEqual({ vouchers: 7, books: 7, correspondence: 7 });
    expect(se.retention.source.title).toContain('Bokföringslag');
    // Seven after a financial year that can end in the next calendar year (SPEC-sales §11).
    expect(se.retention.keepUntil('vouchers', '2027-01-13')).toBe('2035-12-31');
    expect(se.retention.keepUntil('correspondence', '2027-12-31')).toBe('2035-12-31');
  });

  it('needs a privacy notice on the company site', () => {
    expect(se.legalPages.map((page) => [page.id, page.name])).toEqual([
      ['privacy-notice', 'Integritetspolicy'],
    ]);
  });

  it('writes in Swedish, and sends staff to IMY (SPEC-privacy §8.2)', () => {
    expect(se.language).toBe('sv');
    expect(se.dataProtection.authorityFor(null)).toEqual(
      expect.objectContaining({
        name: 'Integritetsskyddsmyndigheten (IMY)',
        address: ['Box 8114', '104 20 Stockholm'],
      }),
    );
    // A state means nothing in Sweden.
    expect(se.dataProtection.authorityFor('BY')).toBe(se.dataProtection.authorityFor(null));
  });

  it('has the Swedish invoice rules and 25 days of leave', () => {
    expect(se.invoiceRules.fSkattNote?.text.sv).toBe('Godkänd för F-skatt');
    expect(se.leave.minimumDays(5)).toBe(25);
  });

  it('gives the Swedish holidays, midsummer included', () => {
    expect(se.holidays(2026).find((holiday) => holiday.id === 'midsummer-day')?.date).toBe(
      '2026-06-20',
    );
  });
});

describe('Germany', () => {
  const de = getJurisdiction('DE');

  it('uses euros with 2 decimals, on Berlin time', () => {
    expect(de.currency).toEqual({ code: 'EUR', minorUnits: 2 });
    expect(de.timeZone).toBe('Europe/Berlin');
  });

  it('has days off that depend on the federal state', () => {
    expect(de.holidaysByState).toBe(true);
    expect(de.holidays(2027, { state: 'BY' }).length).toBeGreaterThan(de.holidays(2027).length);
  });

  it('has town-only days in three states, by their official names', () => {
    const offered = germanStates.flatMap((state) => {
      const days = de.municipalHolidays(state);
      return days.length === 0 ? [] : [[state, days.map((day) => day.name)]];
    });
    expect(offered).toEqual([
      ['BY', ['Augsburger Friedensfest', 'Mariä Himmelfahrt']],
      ['SN', ['Fronleichnam']],
      ['TH', ['Fronleichnam']],
    ]);
    // Without a state there's nothing to switch on.
    expect(de.municipalHolidays(null)).toEqual([]);
  });

  it('gives back every town-only day it offers once a company switches it on', () => {
    for (const state of germanStates) {
      const municipalDays = de.municipalHolidays(state).map((day) => day.id);
      const switchedOn = de
        .holidays(2027, { state, municipalDays })
        .filter((holiday) => holiday.scope === 'some-municipalities');
      expect(switchedOn.map((holiday) => holiday.id)).toEqual(municipalDays);
    }
  });

  it('has 19%, 7% and 0%', () => {
    expect(ratesOn(de, '2026-11-29')).toEqual({ standard: 1900, reduced: 700, exempt: 0 });
  });

  it('has no separate food rate: food is on the reduced rate', () => {
    expect(de.vat.rate('food', '2026-11-29')).toBeUndefined();
  });

  it('starts on 2021-01-01, after the temporary 16% and 5% of 2020', () => {
    expect(de.vat.rates('2020-12-31')).toEqual([]);
    expect(de.vat.rate('standard', '2021-01-01')).toEqual({ id: 'standard', basisPoints: 1900 });
  });

  it('exempts Kleinunternehmer: €25,000 last year and €100,000 this year', () => {
    expect(de.vat.smallBusinessExemption.map((entry) => [entry.validFrom, entry.value])).toEqual([
      [
        '2025-01-01',
        { currentYearLimit: 10_000_000, previousYearLimit: 2_500_000, previousYears: 1 },
      ],
    ]);
  });

  it('checks the Steuernummer and the USt-IdNr., and has no giro number', () => {
    expect(de.validators.taxNumber('21/815/08150')).toEqual({
      ok: true,
      normalized: '21/815/08150',
    });
    expect(de.validators.vatNumber('DE123456789')).toMatchObject({ ok: true });
    expect(de.validators.bankgiro).toBeUndefined();
    expect(de.validators.plusgiro).toBeUndefined();
  });

  it('writes postal codes as five digits', () => {
    expect(de.validators.postalCode('01067')).toEqual({ ok: true, normalized: '01067' });
    expect(de.validators.postalCode('111 22')).toEqual({ ok: true, normalized: '11122' });
  });

  it('numbers quotes AN-2027-0001 and invoices RE-2027-0001 by default', () => {
    expect(de.numbering).toEqual({ quote: 'AN-{YYYY}-{0001}', invoice: 'RE-{YYYY}-{0001}' });
  });

  it('keeps vouchers 8 years, books 10 and letters 6 (§ 147 Abs. 3 AO)', () => {
    expect(de.retention.years).toEqual({ vouchers: 8, books: 10, correspondence: 6 });
    expect(de.retention.source.url).toContain('ao_1977/__147');
    // Counted from the end of the calendar year (§ 147 Abs. 4 AO).
    expect(de.retention.keepUntil('vouchers', '2027-01-13')).toBe('2035-12-31');
    expect(de.retention.keepUntil('correspondence', '2027-12-31')).toBe('2033-12-31');
  });

  it('needs a privacy notice, and no Impressum while companies have no public pages (T29)', () => {
    expect(de.legalPages.map((page) => [page.id, page.name])).toEqual([
      ['privacy-notice', 'Datenschutzerklärung'],
    ]);
  });

  it("writes in German, and sends staff to their federal state's authority (SPEC-privacy §8.2)", () => {
    expect(de.language).toBe('de');
    expect(de.dataProtection.authorityFor('BY')?.name).toBe(
      'Bayerisches Landesamt für Datenschutzaufsicht',
    );
    expect(de.dataProtection.authorityFor('NW')?.address).toEqual([
      'Kavalleriestr. 2-4',
      '40213 Düsseldorf',
    ]);
    expect(de.dataProtection.authorityFor(null)).toBeUndefined();
    expect(de.dataProtection.directory.url).toContain('datenschutzkonferenz-online.de');
  });

  it('knows an authority for each of the 16 states, each with a street and a German postcode', () => {
    const authorities = germanStates.map((state) => de.dataProtection.authorityFor(state));
    expect(new Set(authorities.map((authority) => authority?.name)).size).toBe(16);
    for (const authority of authorities) {
      expect(authority?.address).toHaveLength(2);
      expect(authority?.address[1]).toMatch(/^\d{5} \S/);
      expect(authority?.url).toMatch(/^https:\/\//);
    }
  });

  it('has the German invoice rules and 20 days of leave on a 5-day week', () => {
    expect(de.invoiceRules.fSkattNote).toBeUndefined();
    expect(de.leave.minimumDays(5)).toBe(20);
  });

  it('gives the holidays of the company state', () => {
    const ids = (state: 'BY' | 'BE') => de.holidays(2026, { state }).map((holiday) => holiday.id);
    expect(ids('BY')).toContain('corpus-christi');
    expect(ids('BE')).not.toContain('corpus-christi');
  });
});

describe('in every country', () => {
  it.each(countryCodes)('%s accepts any IBAN country and any BIC', (code) => {
    const { validators } = getJurisdiction(code);
    expect(validators.iban('DE89370400440532013000')).toMatchObject({ ok: true });
    expect(validators.iban('SE4550000000058398257466')).toMatchObject({ ok: true });
    expect(validators.bic('NDEASESS')).toMatchObject({ ok: true });
  });

  it.each(countryCodes)('%s names a company’s numbers in every document language', (code) => {
    const { taxNumber, vatNumber, register } = getJurisdiction(code).companyTerms;
    for (const term of [taxNumber, vatNumber, ...Object.values(register)]) {
      expect(Object.keys(term).sort()).toEqual(['de', 'en', 'sv']);
      expect(Object.values(term)).not.toContain('');
    }
    // An aktiebolag prints its seat (ABL 28 kap. 5 §), a GmbH or UG its register too (§ 35a GmbHG).
    expect(Object.keys(register)).toEqual(
      code === 'SE' ? ['seat'] : ['seat', 'court', 'number', 'directors', 'supervisoryChair'],
    );
  });
});

describe('a receipt without the buyer’s name on it (T50)', () => {
  it('is enough for the VAT up to SEK 4,000 or €250', () => {
    expect(getJurisdiction('SE').vat.simplifiedInvoiceLimit('2026-12-25')).toBe(400_000);
    expect(getJurisdiction('DE').vat.simplifiedInvoiceLimit('2026-12-25')).toBe(25_000);
  });

  it('has no limit on a day before the pack’s first VAT rates', () => {
    expect(getJurisdiction('SE').vat.simplifiedInvoiceLimit('2023-06-30')).toBeUndefined();
    expect(getJurisdiction('SE').vat.simplifiedInvoiceLimit('2023-07-01')).toBe(400_000);
    expect(getJurisdiction('DE').vat.simplifiedInvoiceLimit('2020-12-31')).toBeUndefined();
    expect(getJurisdiction('DE').vat.simplifiedInvoiceLimit('2021-01-01')).toBe(25_000);
  });
});
