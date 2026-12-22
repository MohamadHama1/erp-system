import { describe, expect, it } from 'vitest';
import { countries } from '../../../shared/customers/countries.ts';
import { addressLines, countryName, countryOptions, telOf } from './format.ts';

describe('countries', () => {
  it('are named in the reader’s language', () => {
    expect(countryName('DE', 'sv')).toBe('Tyskland');
    expect(countryName('SE', 'de')).toBe('Schweden');
    expect(countryName('SE', 'ar')).toBe('السويد');
  });

  it('are all there, in the reader’s alphabetical order', () => {
    const swedish = countryOptions('sv').map((option) => option.label);
    expect(swedish).toHaveLength(countries.length);
    // Å and Ö come last in Swedish, and with A and O in German.
    expect(swedish.slice(-2)).toEqual(['Österrike', 'Östtimor']);
    const german = countryOptions('de').map((option) => option.label);
    expect(german.indexOf('Österreich')).toBeLessThan(german.indexOf('Polen'));
  });
});

describe('an address', () => {
  it('shows the lines that are filled in, as on an envelope', () => {
    expect(
      addressLines({
        street: 'Havnegade 4',
        street2: '2. sal',
        postalCode: '1058',
        city: 'København',
      }),
    ).toEqual(['Havnegade 4', '2. sal', '1058 København']);
    expect(addressLines({ street: null, street2: null, postalCode: null, city: 'Lund' })).toEqual([
      'Lund',
    ]);
    expect(addressLines({ street: null, street2: null, postalCode: null, city: null })).toEqual([]);
  });
});

describe('a phone link', () => {
  it.each([
    ['+46 70-174 06 05', 'tel:+46701740605'],
    ['+46 (0)70-174 06 05', 'tel:+46701740605'],
    ['070-174 06 05', 'tel:0701740605'],
    ['(089) 99998-123', 'tel:08999998123'],
    ['0221/4710 256', 'tel:02214710256'],
  ])('%s becomes %s', (phone, link) => {
    expect(telOf(phone)).toBe(link);
  });
});
