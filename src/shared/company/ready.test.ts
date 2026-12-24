// "Ready to invoice" for each situation SPEC-company §14 names: momsbefrielse, F-skatt,
// Kleinunternehmer, a GmbH and a UG.
import { describe, expect, it } from 'vitest';
import { emptyProfile, type CompanyProfile } from './profile.ts';
import { missingForInvoicing, missingForQuotes } from './ready.ts';

const swedish: CompanyProfile = {
  ...emptyProfile('SE', 'Nordvik & Lund AB'),
  street: 'Storgatan 1',
  postalCode: '111 22',
  city: 'Stockholm',
  taxNumber: '202100-5448',
  vatNumber: 'SE202100544801',
  bankgiro: '991-2346',
};

const german: CompanyProfile = {
  ...emptyProfile('DE', 'Hansen Bau GmbH'),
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
  iban: 'DE89370400440532013000',
};

describe('ready to invoice in Sweden', () => {
  it('lists every required field of a new company', () => {
    expect(missingForInvoicing('SE', emptyProfile('SE', 'Nordvik & Lund AB'))).toEqual([
      'street',
      'postalCode',
      'city',
      'taxNumber',
      'vatNumber',
      'bankAccount',
    ]);
  });

  it('is ready with everything filled in', () => {
    expect(missingForInvoicing('SE', swedish)).toEqual([]);
  });

  it("doesn't ask for a VAT number with momsbefrielse on", () => {
    const exempt = { ...swedish, smallBusinessExempt: true, vatNumber: null };
    expect(missingForInvoicing('SE', exempt)).toEqual([]);
  });

  it('asks for nothing more with F-skatt on', () => {
    expect(missingForInvoicing('SE', { ...swedish, fSkatt: true })).toEqual([]);
  });

  it('takes a Bankgiro, a Plusgiro or an IBAN', () => {
    const none = { ...swedish, bankgiro: null };
    expect(missingForInvoicing('SE', none)).toEqual(['bankAccount']);
    expect(missingForInvoicing('SE', { ...none, plusgiro: '123456-6' })).toEqual([]);
    expect(missingForInvoicing('SE', { ...none, iban: 'SE4550000000058398257466' })).toEqual([]);
  });
});

describe('ready to invoice in Germany', () => {
  it('lists every required field of a new company', () => {
    expect(missingForInvoicing('DE', emptyProfile('DE', 'Hansen Bau GmbH'))).toEqual([
      'street',
      'postalCode',
      'city',
      'state',
      'taxIds',
      'legalForm',
      'iban',
    ]);
  });

  it('is ready with everything filled in, as a GmbH or a UG', () => {
    expect(missingForInvoicing('DE', german)).toEqual([]);
    expect(missingForInvoicing('DE', { ...german, legalForm: 'ug' })).toEqual([]);
  });

  it('asks a GmbH or UG for its register details', () => {
    const bare = {
      ...german,
      seat: null,
      registerCourt: null,
      registerNumber: null,
      directors: [],
    };
    const expected = ['seat', 'registerCourt', 'registerNumber', 'directors'];
    expect(missingForInvoicing('DE', bare)).toEqual(expected);
    expect(missingForInvoicing('DE', { ...bare, legalForm: 'ug' })).toEqual(expected);
    expect(missingForInvoicing('DE', { ...bare, legalForm: 'sole-trader' })).toEqual([]);
  });

  it('takes a Steuernummer or a USt-IdNr., even for a Kleinunternehmer', () => {
    const none = { ...german, taxNumber: null };
    expect(missingForInvoicing('DE', none)).toEqual(['taxIds']);
    expect(missingForInvoicing('DE', { ...none, smallBusinessExempt: true })).toEqual(['taxIds']);
    expect(missingForInvoicing('DE', { ...none, vatNumber: 'DE123456789' })).toEqual([]);
  });
});

describe('ready to send quotes (SPEC-sales §3)', () => {
  it('needs a name and an address, and no tax number or bank account', () => {
    expect(missingForQuotes('SE', emptyProfile('SE', 'Nordvik & Lund AB'))).toEqual([
      'street',
      'postalCode',
      'city',
    ]);
    expect(
      missingForQuotes('SE', { ...swedish, taxNumber: null, vatNumber: null, bankgiro: null }),
    ).toEqual([]);
  });

  it('needs a German company to say what it is', () => {
    expect(missingForQuotes('DE', { ...german, legalForm: null })).toEqual(['legalForm']);
    expect(
      missingForQuotes('DE', {
        ...german,
        legalForm: 'sole-trader',
        seat: null,
        registerCourt: null,
        registerNumber: null,
        directors: [],
        iban: null,
      }),
    ).toEqual([]);
  });

  it('needs what a GmbH prints on every letter (§ 35a GmbHG)', () => {
    expect(missingForQuotes('DE', german)).toEqual([]);
    expect(
      missingForQuotes('DE', {
        ...german,
        seat: null,
        registerCourt: null,
        registerNumber: null,
        directors: [],
      }),
    ).toEqual(['seat', 'registerCourt', 'registerNumber', 'directors']);
  });
});
