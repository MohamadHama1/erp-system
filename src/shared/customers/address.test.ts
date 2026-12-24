import { describe, expect, it } from 'vitest';
import { addressLines, countryName } from './address.ts';

describe('an address', () => {
  it('names the country in the language asked for', () => {
    expect(countryName('DE', 'sv')).toBe('Tyskland');
    expect(countryName('SE', 'de')).toBe('Schweden');
    expect(countryName('SE', 'ar')).toBe('السويد');
  });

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
