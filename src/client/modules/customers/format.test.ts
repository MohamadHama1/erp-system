import { describe, expect, it } from 'vitest';
import { countries } from '../../../shared/customers/countries.ts';
import { countryOptions } from './format.ts';

describe('countries', () => {
  it('are all there, in the reader’s alphabetical order', () => {
    const swedish = countryOptions('sv').map((option) => option.label);
    expect(swedish).toHaveLength(countries.length);
    // Å and Ö come last in Swedish, and with A and O in German.
    expect(swedish.slice(-2)).toEqual(['Österrike', 'Östtimor']);
    const german = countryOptions('de').map((option) => option.label);
    expect(german.indexOf('Österreich')).toBeLessThan(german.indexOf('Polen'));
  });
});
