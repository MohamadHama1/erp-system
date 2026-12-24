// What a quote prints about its two sides (SPEC-sales §3, §5, §8, T42).
import { describe, expect, it } from 'vitest';
import { emptyProfile, type CompanyProfile } from '../company/profile.ts';
import { printedBuyer, printedNotes, printedPayee, printedSeller } from './printed.ts';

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
  taxNumber: '21/815/08150',
  legalForm: 'gmbh',
  seat: 'Hamburg',
  registerCourt: 'Amtsgericht Hamburg',
  registerNumber: 'HRB 123456',
  directors: ['Jonas Hansen'],
  iban: 'DE89370400440532013000',
};

describe('the seller', () => {
  it('is the company, without its bank account', () => {
    const seller = printedSeller('SE', swedish);
    expect(seller).toEqual({
      name: 'Nordvik & Lund AB',
      street: 'Storgatan 1',
      street2: null,
      postalCode: '111 22',
      city: 'Stockholm',
      country: 'SE',
      taxNumber: '202100-5448',
      vatNumber: 'SE202100544801',
      register: null,
    });
    expect(JSON.stringify(seller)).not.toContain('991-2346');
  });

  it('shows no VAT number while it’s exempt', () => {
    const seller = printedSeller('SE', { ...swedish, smallBusinessExempt: true });
    expect(seller).toMatchObject({ vatNumber: null, taxNumber: '202100-5448' });
  });

  it('shows a German company’s Steuernummer only without a USt-IdNr.', () => {
    expect(printedSeller('DE', german)).toMatchObject({
      taxNumber: '21/815/08150',
      vatNumber: null,
    });
    const both = { ...german, vatNumber: 'DE123456788' };
    expect(printedSeller('DE', both)).toMatchObject({ taxNumber: null, vatNumber: 'DE123456788' });
    const exempt = { ...both, smallBusinessExempt: true };
    expect(printedSeller('DE', exempt)).toMatchObject({
      taxNumber: '21/815/08150',
      vatNumber: null,
    });
  });

  it('has an aktiebolag’s seat (ABL 28 kap. 5 §), and no other Swedish company’s', () => {
    const aktiebolag = { ...swedish, aktiebolag: true, seat: 'Stockholm' };
    expect(printedSeller('SE', aktiebolag).register).toEqual({
      seat: 'Stockholm',
      court: null,
      number: null,
      directors: [],
      supervisoryChair: null,
    });
    expect(printedSeller('SE', { ...swedish, aktiebolag: false }).register).toBeNull();
  });

  it('has a GmbH’s register details, and nobody else’s', () => {
    expect(printedSeller('DE', german).register).toEqual({
      seat: 'Hamburg',
      court: 'Amtsgericht Hamburg',
      number: 'HRB 123456',
      directors: ['Jonas Hansen'],
      supervisoryChair: null,
    });
    expect(printedSeller('DE', { ...german, legalForm: 'sole-trader' }).register).toBeNull();
  });
});

describe('the seller on an invoice', () => {
  it('says where to pay', () => {
    expect(printedPayee('SE', swedish)).toEqual({
      ...printedSeller('SE', swedish),
      bank: { bankgiro: '991-2346', plusgiro: null, iban: null, bic: null },
    });
  });
});

describe('the buyer', () => {
  it('is a name and an address, without the contact person or anything else (DB-5)', () => {
    const customer = {
      name: 'Lindholm Bygg AB',
      street: 'Kajgatan 4',
      street2: null,
      postalCode: '211 19',
      city: 'Malmö',
      country: 'SE' as const,
      contactName: 'Eva Berg',
      email: 'eva@lindholm-bygg.example',
      phone: '+46 40 12 34 56',
    };
    expect(printedBuyer(customer)).toEqual({
      name: 'Lindholm Bygg AB',
      street: 'Kajgatan 4',
      street2: null,
      postalCode: '211 19',
      city: 'Malmö',
      country: 'SE',
    });
  });
});

describe('the notes', () => {
  it('are the exemption’s and F-skatt, in the document’s language', () => {
    const both = { smallBusinessExempt: true, fSkatt: true };
    expect(printedNotes('SE', both, 'sv')).toEqual([
      expect.stringContaining('undantagen från momsplikt'),
      expect.stringContaining('F-skatt'),
    ]);
    expect(printedNotes('DE', { smallBusinessExempt: true, fSkatt: false }, 'de')).toEqual([
      expect.stringContaining('§ 19 UStG'),
    ]);
  });

  it('are none for a company with neither', () => {
    expect(printedNotes('SE', { smallBusinessExempt: false, fSkatt: false }, 'en')).toEqual([]);
  });

  it('has no F-skatt in Germany', () => {
    expect(printedNotes('DE', { smallBusinessExempt: false, fSkatt: true }, 'de')).toEqual([]);
  });
});
