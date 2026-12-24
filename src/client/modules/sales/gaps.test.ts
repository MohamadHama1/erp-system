import i18next, { type TFunction } from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Unprintable } from '../../../shared/sales/printable.ts';
import en from '../../i18n/en.json';
import { gapsByPage, gapText, unprintableHere, unprintableText } from './gaps.ts';

describe('what’s missing, by the page that fills it (§5)', () => {
  it('sends an address to the customer, and everything else to the document', () => {
    expect(
      gapsByPage(['customerStreet', 'customerPostalCode', 'customerCity', 'supply', 'lines']),
    ).toEqual({
      document: ['supply', 'lines'],
      customer: ['customerStreet', 'customerPostalCode', 'customerCity'],
    });
    // Another customer has to be chosen, which is done on the document.
    expect(gapsByPage(['customerArchived']).document).toEqual(['customerArchived']);
  });

  it('says from which day another VAT rate applies, as the reader writes dates', () => {
    const t = ((key: string, { date }: { date: string }) => `${key}: ${date}`) as TFunction;
    expect(gapText(t, 'rateChanged', 'en', '2026-04-01')).toBe(
      'sales.gaps.rateChanged: April 1, 2026',
    );
  });
});

describe('what a PDF can’t show, in the reader’s words (§9)', () => {
  let t: TFunction;
  beforeAll(async () => {
    const texts = i18next.createInstance();
    t = await texts.init({
      lng: 'en',
      resources: { en: { translation: en } },
      interpolation: { escapeValue: false },
    });
  });
  const said = (found: Unprintable, country: 'SE' | 'DE' = 'SE') =>
    unprintableText(t, found, { country, language: 'en' });

  it('says it next to the field while someone types, and nothing about ordinary text', () => {
    expect(unprintableHere(t, 'Round oak table, 70 cm\nOiled twice')).toBeUndefined();
    expect(unprintableHere(t, 'Oak table 🎨')).toBe(
      'The PDF can’t show this: 🎨 Write it another way before it goes out.',
    );
  });

  it('names the field as its own page does, and the line it’s on', () => {
    const on = 'document';
    expect(said({ on, field: 'description', line: 12, characters: '🎨' })).toBe(
      'Line 12, Description: 🎨',
    );
    expect(said({ on, field: 'exemptReason', line: 1, characters: '→' })).toBe(
      'Line 1, Why there’s no VAT: →',
    );
    expect(said({ on, field: 'reference', characters: '✓' })).toBe('Customer’s reference: ✓');
    expect(said({ on, field: 'text', characters: '漢' })).toMatch(/: 漢$/);
    expect(said({ on: 'customer', field: 'name', characters: '漢字' })).toBe('Name: 漢字');
    expect(said({ on: 'customer', field: 'street2', characters: '→' })).toBe('Address line 2: →');
  });

  it('has a name for every field of the company', () => {
    const everywhere = ['name', 'street', 'street2', 'postalCode', 'city', 'seat'] as const;
    // On a GmbH's or UG's letters only (§ 35a GmbHG).
    const german = ['registerCourt', 'registerNumber', 'directors', 'supervisoryChair'] as const;
    for (const [country, fields] of [
      ['SE', everywhere],
      ['DE', [...everywhere, ...german]],
    ] as const) {
      for (const field of fields) {
        const text = said({ on: 'company', field, characters: '漢' }, country);
        expect(text).toMatch(/: 漢$/);
        // The field's own name in the code would be the last resort.
        expect(text).not.toBe(`${field}: 漢`);
      }
    }
  });
});
