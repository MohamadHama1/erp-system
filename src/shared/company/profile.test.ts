// The profile's schemas (SPEC-company §3, §14). The ID and bank numbers are official examples
// (Skatteverket, Bankgirot, the IBAN registry) or made up.
import { describe, expect, it } from 'vitest';
import {
  bankBody,
  countryBody,
  emptyProfile,
  germanDetails,
  swedishDetails,
  type CompanyProfile,
} from './profile.ts';

/** The details part of a profile, as the page sends it. */
function detailsOf(profile: CompanyProfile, country: 'SE' | 'DE') {
  const { bankgiro, plusgiro, iban, bic, ...rest } = profile;
  void [bankgiro, plusgiro, iban, bic];
  if (country === 'SE') {
    const { state, legalForm, registerCourt, registerNumber, ...swedish } = rest;
    const { municipalDays, directors, supervisoryChair, ...only } = swedish;
    void [state, municipalDays, legalForm, registerCourt, registerNumber];
    void [directors, supervisoryChair];
    return only;
  }
  const { fSkatt, aktiebolag, ...german } = rest;
  void [fSkatt, aktiebolag];
  return german;
}

const swedish = {
  ...detailsOf(emptyProfile('SE', 'Nordvik & Lund AB'), 'SE'),
  street: 'Storgatan 1',
  postalCode: '11122',
  city: 'Stockholm',
  taxNumber: '2021005448',
  vatNumber: 'se 2021 0054 4801',
};

const german = {
  ...detailsOf(emptyProfile('DE', 'Hansen Bau GmbH'), 'DE'),
  street: 'Hafenstraße 5',
  postalCode: '20095',
  city: 'Hamburg',
  state: 'HH',
  taxNumber: '21/815/08150',
  legalForm: 'gmbh',
  seat: 'Hamburg',
  registerCourt: 'Amtsgericht Hamburg',
  registerNumber: 'HRB 123456',
  directors: ['Jonas Hansen'],
};

const issues = (result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  Object.fromEntries(
    (result.error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]),
  );

describe('Swedish details', () => {
  it('save numbers in their standard form', () => {
    const parsed = swedishDetails.parse(swedish);
    expect(parsed).toMatchObject({
      postalCode: '111 22',
      taxNumber: '202100-5448',
      vatNumber: 'SE202100544801',
      paymentTermsDays: 14,
      quoteNumbering: 'O-{YYYY}-{0001}',
      invoiceNumbering: 'F-{YYYY}-{0001}',
    });
  });

  it('keep the seat of an aktiebolag, and of no other company', () => {
    const seat = (aktiebolag: boolean | null) =>
      swedishDetails.parse({ ...swedish, aktiebolag, seat: ' Stockholm ' }).seat;
    expect(seat(true)).toBe('Stockholm');
    expect(seat(false)).toBeNull();
    // Nobody has answered yet, so there's no default either way.
    expect(emptyProfile('SE', 'Nordvik & Lund AB').aktiebolag).toBeNull();
    expect(seat(null)).toBeNull();
  });

  it('save empty texts as nothing', () => {
    const parsed = swedishDetails.parse({ ...swedish, street2: '  ', privacyContact: '' });
    expect(parsed.street2).toBeNull();
    expect(parsed.privacyContact).toBeNull();
  });

  it("map every validator's refusal to its field, without the input", () => {
    const result = swedishDetails.safeParse({
      ...swedish,
      postalCode: '1112',
      taxNumber: '202100-5449',
      vatNumber: 'SE20210054480',
    });
    expect(issues(result)).toEqual({
      postalCode: 'format',
      taxNumber: 'check-digit',
      vatNumber: 'format',
    });
    expect(JSON.stringify(result.error)).not.toContain('202100');
  });

  it("refuse a VAT number that isn't the org. number's", () => {
    const result = swedishDetails.safeParse({ ...swedish, vatNumber: 'SE556047352101' });
    expect(issues(result)).toEqual({ vatNumber: 'mismatch' });
  });

  it("don't keep a VAT number with momsbefrielse on", () => {
    const parsed = swedishDetails.parse({
      ...swedish,
      smallBusinessExempt: true,
      vatNumber: 'SE556047352101',
    });
    expect(parsed.vatNumber).toBeNull();
  });

  it("refuse Germany's fields", () => {
    expect(swedishDetails.safeParse({ ...swedish, state: 'HH' }).success).toBe(false);
  });

  it.each([
    ['name', ''],
    ['name', 'x'.repeat(101)],
    ['name', 'Nordvik\nLund'],
    ['street', 'x'.repeat(101)],
    ['city', 'x'.repeat(61)],
    ['paymentTermsDays', -1],
    ['paymentTermsDays', 121],
    ['paymentTermsDays', 1.5],
    ['privacyContact', 'not an email'],
    ['invoiceNumbering', 'F-{YYYY}'],
  ])('refuse %s = %j', (field, value) => {
    const result = swedishDetails.safeParse({ ...swedish, [field]: value });
    expect(Object.keys(issues(result))).toEqual([field]);
  });

  it('keep INP-2 strings as plain text', () => {
    const name = '<img src=x onerror=alert(1)>';
    expect(swedishDetails.parse({ ...swedish, name }).name).toBe(name);
  });
});

describe('German details', () => {
  it('keep the register details of a GmbH or UG', () => {
    expect(germanDetails.parse(german)).toMatchObject({
      seat: 'Hamburg',
      registerNumber: 'HRB 123456',
      directors: ['Jonas Hansen'],
    });
    expect(germanDetails.parse({ ...german, legalForm: 'ug' }).directors).toEqual(['Jonas Hansen']);
  });

  it('drop the register details for any other form', () => {
    const parsed = germanDetails.parse({ ...german, legalForm: 'sole-trader' });
    expect(parsed).toMatchObject({
      seat: null,
      registerCourt: null,
      registerNumber: null,
      directors: [],
      supervisoryChair: null,
    });
  });

  it('check the Steuernummer, the USt-IdNr. and the postal code', () => {
    const result = germanDetails.safeParse({
      ...german,
      taxNumber: '21-815',
      vatNumber: 'DE12345678',
      postalCode: '2009',
    });
    expect(issues(result)).toEqual({
      taxNumber: 'format',
      vatNumber: 'format',
      postalCode: 'format',
    });
  });

  it('take one of the 16 states and five legal forms', () => {
    expect(issues(germanDetails.safeParse({ ...german, state: 'XX' }))).toHaveProperty('state');
    expect(issues(germanDetails.safeParse({ ...german, legalForm: 'ag' }))).toHaveProperty(
      'legalForm',
    );
  });

  it('take 1 to 10 managing directors, each a plain name', () => {
    const eleven = Array.from({ length: 11 }, (_, index) => `Person ${index}`);
    expect(issues(germanDetails.safeParse({ ...german, directors: eleven }))).toHaveProperty(
      'directors',
    );
    expect(issues(germanDetails.safeParse({ ...german, directors: [''] }))).toHaveProperty(
      'directors.0',
    );
  });

  it('keep the town-only holidays the state has, each once and in its own order', () => {
    const kept = (state: string | null, municipalDays: string[]) =>
      germanDetails.parse({ ...german, state, municipalDays }).municipalDays;
    expect(kept('BY', ['assumption-day', 'peace-festival', 'assumption-day'])).toEqual([
      'peace-festival',
      'assumption-day',
    ]);
    // Another state's, or a day without a state, isn't stored.
    expect(kept('SN', ['assumption-day', 'corpus-christi'])).toEqual(['corpus-christi']);
    expect(kept('NW', ['corpus-christi'])).toEqual([]);
    expect(kept(null, ['corpus-christi'])).toEqual([]);
  });

  it('refuse a day that is town-only nowhere, and an endless list', () => {
    const refused = (municipalDays: unknown) =>
      Object.keys(issues(germanDetails.safeParse({ ...german, municipalDays })));
    expect(refused(['christmas-day'])).toEqual(['municipalDays.0']);
    expect(refused(Array.from({ length: 4 }, () => 'corpus-christi'))).toEqual(['municipalDays']);
    expect(refused('corpus-christi')).toEqual(['municipalDays']);
  });

  it("refuse Sweden's fields", () => {
    expect(germanDetails.safeParse({ ...german, fSkatt: true }).success).toBe(false);
  });
});

describe('bank details', () => {
  it('check and normalise Sweden’s', () => {
    expect(
      bankBody.SE.parse({
        bankgiro: '9912346',
        plusgiro: '1234566',
        iban: 'se45 5000 0000 0583 9825 7466',
        bic: 'ndeasess',
      }),
    ).toEqual({
      bankgiro: '991-2346',
      plusgiro: '123456-6',
      iban: 'SE4550000000058398257466',
      bic: 'NDEASESS',
    });
  });

  it('keep a BIC only with an IBAN', () => {
    const parsed = bankBody.SE.parse({
      bankgiro: '9912346',
      plusgiro: null,
      iban: '',
      bic: 'NDEASESS',
    });
    expect(parsed.bic).toBeNull();
  });

  it('refuse a bad number, by its reason', () => {
    const result = bankBody.DE.safeParse({ iban: 'DE89370400440532013001', bic: 'COBADEFF' });
    expect(issues(result)).toEqual({ iban: 'check-digit' });
  });

  it("refuse Sweden's giro numbers in Germany", () => {
    expect(bankBody.DE.safeParse({ iban: null, bic: null, bankgiro: '9912346' }).success).toBe(
      false,
    );
  });
});

describe('the country', () => {
  it('is SE or DE', () => {
    expect(countryBody.safeParse({ country: 'DE' }).success).toBe(true);
    expect(countryBody.safeParse({ country: 'NO' }).success).toBe(false);
  });
});
