import { describe, expect, it } from 'vitest';
import {
  editableNumber,
  formatAmount,
  formatMoney,
  formatQuantity,
  formatRate,
  parseNumber,
} from './amounts.ts';

/** Intl puts no-break spaces and direction marks between things; a reader sees plain text. */
const seen = (text: string) =>
  text
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/[\u200e\u200f\u061c]/g, '')
    .replace('\u2212', '-');

const languages = ['en', 'sv', 'de', 'ar'] as const;

describe('amounts as they’re shown', () => {
  it('follow the language, in the company’s currency', () => {
    expect(seen(formatMoney(1_001_888, 'SE', 'en'))).toBe('SEK 10,018.88');
    expect(seen(formatMoney(1_001_888, 'SE', 'sv'))).toBe('10 018,88 kr');
    expect(seen(formatMoney(95_397, 'DE', 'de'))).toBe('953,97 €');
    expect(seen(formatMoney(-95_397, 'DE', 'en'))).toBe('-€953.97');
    expect(seen(formatMoney(99_999_999_999, 'DE', 'en'))).toBe('€999,999,999.99');
  });

  it('always have two decimals, and quantities only the ones they need', () => {
    expect(seen(formatAmount(85_000, 'sv'))).toBe('850,00');
    expect(seen(formatQuantity(7500, 'en'))).toBe('7.5');
    expect(seen(formatQuantity(1000, 'en'))).toBe('1');
    expect(seen(formatQuantity(99_999_999, 'de'))).toBe('99.999,999');
  });

  it('write a rate as a percentage', () => {
    expect(seen(formatRate(2500, 'en'))).toBe('25%');
    expect(seen(formatRate(700, 'de'))).toBe('7 %');
    expect(seen(formatRate(0, 'sv'))).toBe('0 %');
  });
});

describe('typed numbers (§4)', () => {
  it.each([
    ['850', 85_000],
    ['850,5', 85_050],
    ['850.50', 85_050],
    ['1 249,50', 124_950],
    ['1\u00a0249,50', 124_950],
    ['1.249,50', 124_950],
    ['1,249.50', 124_950],
    ["1'249.50", 124_950],
    ['9.999.999,99', 999_999_999],
    ['1.249.000', 124_900_000],
    ['-500', -50_000],
    ['\u2212500,00', -50_000],
    ['0', 0],
    ['-0', 0],
    [',5', 50],
    ['5,', 500],
    ['٨٥٠٫٥٠', 85_050],
    ['۱۲۳', 12_300],
  ])('reads the price %s the same in every language', (typed, minor) => {
    for (const language of languages) expect(parseNumber(typed, 2, language)).toBe(minor);
  });

  it.each([
    '',
    ' ',
    '-',
    '.',
    ',',
    'abc',
    '12a',
    '1-2',
    '1,2,3',
    '1.24.500',
    '1,249.500,5',
    '1.249,50,1',
    '1,5.5',
    '12.3456',
    '1e5',
    '99999999999999999',
  ])('doesn’t guess what %j means', (typed) => {
    for (const language of languages) expect(parseNumber(typed, 2, language)).toBeUndefined();
  });

  it('lets the language decide where one mark could be either', () => {
    // A thousand and more in English, one and a bit in German and Swedish.
    expect(parseNumber('1,249', 3, 'en')).toBe(1_249_000);
    expect(parseNumber('1,249', 3, 'de')).toBe(1249);
    expect(parseNumber('1,249', 3, 'sv')).toBe(1249);
    expect(parseNumber('1.249', 3, 'de')).toBe(1_249_000);
    expect(parseNumber('1.249', 3, 'en')).toBe(1249);
    expect(parseNumber('0,125', 3, 'en')).toBe(125);
    expect(parseNumber('1249,500', 3, 'en')).toBe(1_249_500);
    // Money has two decimals: what isn't thousands here is a mistake, never a thousandth of it.
    expect(parseNumber('1,249', 2, 'en')).toBe(124_900);
    expect(parseNumber('1,249', 2, 'sv')).toBeUndefined();
  });

  it('come back the same from a field that started with them', () => {
    for (const language of languages) {
      for (const minor of [0, 5, 50, 85_000, 124_950, 124_900, -50_000, 999_999_999]) {
        expect(parseNumber(editableNumber(minor, 2, language), 2, language)).toBe(minor);
      }
      for (const thousandths of [1, 125, 1000, 1249, 7500, 1_249_000, 99_999_999]) {
        const text = editableNumber(thousandths, 3, language);
        expect(parseNumber(text, 3, language)).toBe(thousandths);
      }
    }
  });

  it('start a field without thousands marks, and with decimals only where money has some', () => {
    expect(editableNumber(124_950, 2, 'sv')).toBe('1249,50');
    expect(editableNumber(124_900, 2, 'en')).toBe('1249');
    expect(editableNumber(-50_000, 2, 'sv')).toBe('-500');
    expect(editableNumber(7500, 3, 'de')).toBe('7,5');
    expect(editableNumber(7500, 3, 'ar')).toBe('7.5');
  });
});
