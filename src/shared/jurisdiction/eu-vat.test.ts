// VAT numbers from every EU country (SPEC-customers §5, T32), against the Commission's own table
// (VIES FAQ, Question 11). Every number here is made up: digits in order, not a real company's.
import { describe, expect, it } from 'vitest';
import { euVatExample, euVatSource, validateEuVatNumber } from './eu-vat.ts';

/** The 27 member states' ISO codes, and the United Kingdom's for Northern Ireland. */
const countries =
  'AT BE BG CY CZ DE DK EE ES FI FR GB GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' ');

const accepted: [country: string, number: string][] = [
  ['Austria', 'ATU12345678'],
  ['Belgium, starting with 0', 'BE0123456789'],
  ['Belgium, starting with 1', 'BE1123456789'],
  ['Bulgaria, 9 digits', 'BG123456789'],
  ['Bulgaria, 10 digits', 'BG1234567890'],
  ['Cyprus', 'CY12345678L'],
  ['Czechia, 8 digits', 'CZ12345678'],
  ['Czechia, 9 digits', 'CZ123456789'],
  ['Czechia, 10 digits', 'CZ1234567890'],
  ['Germany', 'DE123456789'],
  ['Denmark', 'DK12345678'],
  ['Estonia', 'EE123456789'],
  ['Greece', 'EL123456789'],
  ['Spain, a letter first', 'ESB12345678'],
  ['Spain, a letter last', 'ES12345678Z'],
  ['Spain, a letter at both ends', 'ESX1234567L'],
  ['Finland', 'FI12345678'],
  ['France, two digits first', 'FR12345678901'],
  ['France, letters first', 'FRXX345678901'],
  ['Croatia', 'HR12345678901'],
  ['Hungary', 'HU12345678'],
  ['Ireland, the older form', 'IE1A34567T'],
  ['Ireland, the older form with a sign', 'IE1+34567T'],
  ['Ireland, all digits and a letter', 'IE1234567T'],
  ['Ireland, two letters last', 'IE1234567WA'],
  ['Italy', 'IT12345678901'],
  ['Lithuania, 9 digits', 'LT123456789'],
  ['Lithuania, 12 digits', 'LT123456789012'],
  ['Luxembourg', 'LU12345678'],
  ['Latvia', 'LV12345678901'],
  ['Malta', 'MT12345678'],
  ['the Netherlands', 'NL123456789B01'],
  ['Poland', 'PL1234567890'],
  ['Portugal', 'PT123456789'],
  ['Romania, the shortest', 'RO12'],
  ['Romania, the longest', 'RO1234567890'],
  ['Sweden', 'SE202100544801'], // Skatteverket's own
  ['Slovenia', 'SI12345678'],
  ['Slovakia', 'SK1234567890'],
  ['Northern Ireland, 9 digits', 'XI123456789'],
  ['Northern Ireland, 12 digits', 'XI123456789012'],
  ['Northern Ireland, a government department', 'XIGD123'],
  ['Northern Ireland, a health authority', 'XIHA123'],
];

const refused: [why: string, number: string][] = [
  ['Austria without its U', 'AT123456789'],
  ['Austria, one digit short', 'ATU1234567'],
  ['Belgium starting with 2', 'BE2123456789'],
  ['Belgium, the 9 digits used before 2005', 'BE123456789'],
  ['Bulgaria, 8 digits', 'BG12345678'],
  ['Cyprus without its letter', 'CY123456789'],
  ['Czechia, 7 digits', 'CZ1234567'],
  ['Germany, 8 digits', 'DE12345678'],
  ['Denmark, 9 digits', 'DK123456789'],
  ['Estonia, 8 digits', 'EE12345678'],
  ['Greece as GR: VIES uses EL', 'GR123456789'],
  ['Spain without a letter', 'ES123456789'],
  ['Finland, 9 digits', 'FI123456789'],
  ['France, a letter among the last 9', 'FR1234567890A'],
  ['Croatia, 10 digits', 'HR1234567890'],
  ['Hungary, 9 digits', 'HU123456789'],
  ['Ireland, no letter last', 'IE12345678'],
  ['Ireland, a sign in the newer form', 'IE1+34567WA'],
  ['Italy, 10 digits', 'IT1234567890'],
  ['Lithuania, 10 digits', 'LT1234567890'],
  ['Luxembourg, 7 digits', 'LU1234567'],
  ['Latvia, 10 digits', 'LV1234567890'],
  ['Malta, 7 digits', 'MT1234567'],
  ['the Netherlands, 11 characters', 'NL12345678B01'],
  ['Poland, 9 digits', 'PL123456789'],
  ['Portugal, 8 digits', 'PT12345678'],
  ['Romania, 1 digit', 'RO1'],
  ['Romania, 11 digits', 'RO12345678901'],
  ['Sweden not ending in 01', 'SE202100544802'],
  ['Slovenia, 7 digits', 'SI1234567'],
  ['Slovakia, 9 digits', 'SK123456789'],
  ['Northern Ireland, 10 digits', 'XI1234567890'],
  ['Northern Ireland, another department code', 'XIAB123'],
  ['the rest of the United Kingdom', 'GB123456789'],
  ['Switzerland', 'CHE123456789'],
  ['Norway', 'NO123456789'],
  ['a number with no country', '123456789'],
  ['a country with no number', 'DK'],
  ['nothing', ''],
  ['full-width digits', 'DK１２３４５６７８'],
  ['a letter that upper-cases to two', 'FRß345678901'],
  ['a name every object has', 'constructor'],
];

describe('validateEuVatNumber', () => {
  it.each(accepted)('takes %s: %s', (_country, number) => {
    expect(validateEuVatNumber(number)).toEqual({ ok: true, normalized: number });
  });

  it.each(refused)('refuses %s: %s', (_why, number) => {
    expect(validateEuVatNumber(number)).toEqual({ ok: false, reason: 'format' });
  });

  it('writes the number without spaces, dots and hyphens, in capitals', () => {
    expect(validateEuVatNumber(' be 0123.456.789 ')).toEqual({
      ok: true,
      normalized: 'BE0123456789',
    });
    expect(validateEuVatNumber('atu 1234-5678')).toEqual({ ok: true, normalized: 'ATU12345678' });
    expect(validateEuVatNumber('SE 202100-5448 01')).toEqual({
      ok: true,
      normalized: 'SE202100544801',
    });
  });

  it('keeps Sweden’s own check digit', () => {
    expect(validateEuVatNumber('SE202100544901')).toEqual({ ok: false, reason: 'check-digit' });
  });

  it('has a case for every country it takes', () => {
    const tested = new Set(accepted.map(([, number]) => number.slice(0, 2)));
    const prefixes = countries.map((country) => euVatExample(country)?.slice(0, 2));
    expect([...tested].sort()).toEqual([...prefixes].sort());
  });
});

describe('euVatExample', () => {
  it.each(countries)('shows a number in %s’s own format', (country) => {
    const example = euVatExample(country);
    expect(example).toBeDefined();
    expect(validateEuVatNumber(example ?? '').ok).toBe(true);
  });

  it.each(['CH', 'NO', 'US', 'EL', 'XI', 'toString', ''])('has none for %j', (country) => {
    expect(euVatExample(country)).toBeUndefined();
  });
});

describe('the source', () => {
  // Like every source in the packs (freshness.test.ts): official, and re-checked every year.
  it('is the Commission’s page, checked within the last 12 months', () => {
    expect(new URL(euVatSource.url).hostname).toBe('ec.europa.eu');
    const oldest = new Date();
    oldest.setUTCMonth(oldest.getUTCMonth() - 12);
    expect(euVatSource.checked >= oldest.toISOString().slice(0, 10)).toBe(true);
    expect(euVatSource.checked <= new Date().toISOString().slice(0, 10)).toBe(true);
  });
});
