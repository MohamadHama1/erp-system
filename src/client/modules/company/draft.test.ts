import { describe, expect, it } from 'vitest';
import { emptyProfile } from '../../../shared/company/profile.ts';
import {
  bankBodyOf,
  bankDraftOf,
  checkBank,
  checkDetails,
  detailsBodyOf,
  detailsDraftOf,
} from './draft.ts';

const swedish = () => ({
  ...detailsDraftOf(emptyProfile('SE', 'Nordvik & Lund AB')),
  street: 'Hamngatan 12',
  postalCode: '11147',
  city: 'Stockholm',
  taxNumber: '559123-4561',
  vatNumber: 'SE559123456101',
});

describe('the details form', () => {
  it('starts from the profile, with nothing as empty text', () => {
    const draft = detailsDraftOf(emptyProfile('DE', 'Bergmann Haustechnik GmbH'));
    expect(draft).toMatchObject({
      name: 'Bergmann Haustechnik GmbH',
      street: '',
      paymentTermsDays: '14',
      quoteNumbering: 'AN-{YYYY}-{0001}',
      state: '',
      directors: '',
    });
  });

  it('sends only the country’s own fields', () => {
    const body = detailsBodyOf('SE', swedish());
    expect(body).toHaveProperty('fSkatt');
    expect(body).not.toHaveProperty('state');
    const german = detailsBodyOf('DE', {
      ...swedish(),
      state: 'NW',
      legalForm: 'gmbh',
      directors: ' Greta Bergmann \n\nOle Brandt',
    });
    expect(german).toMatchObject({ state: 'NW', directors: ['Greta Bergmann', 'Ole Brandt'] });
    expect(german).not.toHaveProperty('fSkatt');
    expect(german).not.toHaveProperty('aktiebolag');
  });

  it('asks a Swedish company whether it’s an aktiebolag, and sends no answer it wasn’t given', () => {
    const profile = emptyProfile('SE', 'Nordvik & Lund AB');
    expect(detailsDraftOf(profile).aktiebolag).toBe('');
    expect(detailsBodyOf('SE', swedish())).toMatchObject({ aktiebolag: null });
    expect(detailsDraftOf({ ...profile, aktiebolag: true }).aktiebolag).toBe('yes');
    expect(detailsDraftOf({ ...profile, aktiebolag: false }).aktiebolag).toBe('no');
    expect(detailsBodyOf('SE', { ...swedish(), aktiebolag: 'yes', seat: 'Malmö' })).toMatchObject({
      aktiebolag: true,
      seat: 'Malmö',
    });
    expect(detailsBodyOf('SE', { ...swedish(), aktiebolag: 'no' })).toMatchObject({
      aktiebolag: false,
    });
  });

  it('sends the town-only holidays as chosen: the schema keeps the state’s own', () => {
    const profile = { ...emptyProfile('DE', 'Bergmann Haustechnik GmbH'), state: 'BY' as const };
    const draft = detailsDraftOf({ ...profile, municipalDays: ['assumption-day'] });
    expect(detailsBodyOf('DE', draft)).toMatchObject({ municipalDays: ['assumption-day'] });
    // Another state's choice stays on the form until it's saved, and isn't wrong there.
    const moved = { ...draft, street: 'Lindenstraße 4', postalCode: '01067', city: 'Dresden' };
    expect(checkDetails('DE', { ...moved, state: 'SN' })).toBeUndefined();
    expect(detailsBodyOf('SE', draft)).not.toHaveProperty('municipalDays');
  });

  it('passes a complete Swedish form, and names what’s wrong in one that isn’t', () => {
    expect(checkDetails('SE', swedish())).toBeUndefined();
    expect(
      checkDetails('SE', {
        ...swedish(),
        name: ' ',
        taxNumber: '559123-4562',
        vatNumber: 'SE202100544801',
        paymentTermsDays: '14 days',
        invoiceNumbering: 'F-{YYYY}',
      }),
    ).toEqual({
      name: 'too_small',
      taxNumber: 'check-digit',
      paymentTermsDays: 'invalid_type',
      invoiceNumbering: 'counter',
    });
    // The VAT number is checked against the org. number once both are right.
    expect(checkDetails('SE', { ...swedish(), vatNumber: 'SE202100544801' })).toEqual({
      vatNumber: 'mismatch',
    });
  });
});

describe('the bank form', () => {
  it('sends Sweden’s giro numbers, and Germany’s IBAN and BIC only', () => {
    const draft = { ...bankDraftOf(emptyProfile('SE', 'X')), bankgiro: '991-2346' };
    expect(bankBodyOf('SE', draft)).toEqual({
      bankgiro: '991-2346',
      plusgiro: '',
      iban: '',
      bic: '',
    });
    expect(bankBodyOf('DE', draft)).toEqual({ iban: '', bic: '' });
    expect(checkBank('SE', draft)).toBeUndefined();
    expect(checkBank('DE', { ...draft, iban: 'DE89370400440532013001' })).toEqual({
      iban: 'check-digit',
    });
  });
});
