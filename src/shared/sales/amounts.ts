// Amounts, quantities and VAT rates as people write them (SPEC-sales §4, §16, T42): shown in a
// language, and read back from what's typed. Everything between is whole numbers: öre or cents,
// thousandths, and basis points.
import type { CountryCode } from '../jurisdiction/types.ts';
import { getJurisdiction } from '../jurisdiction/index.ts';

/** Money with its currency, such as "SEK 10,018.88" or "10 018,88 kr". */
export function formatMoney(minor: number, country: CountryCode, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: getJurisdiction(country).currency.code,
  }).format(minor / 100);
}

/** Money without its currency, for a column of amounts in the same one. */
export function formatAmount(minor: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

/** A quantity from its thousandths: 7500 is "7.5". */
export function formatQuantity(thousandths: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(thousandths / 1000);
}

/** A VAT rate from its basis points: 2500 is "25%". */
export function formatRate(basisPoints: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(
    basisPoints / 10_000,
  );
}

/** A number for a field to start with: written as in that language, without thousands marks. */
export function editableNumber(scaled: number, decimals: 2 | 3, locale: string): string {
  return new Intl.NumberFormat(locale, {
    useGrouping: false,
    // 850.00 is how money is written, and 7.5 how hours are.
    minimumFractionDigits: decimals === 2 && scaled % 100 !== 0 ? 2 : 0,
    maximumFractionDigits: decimals,
    numberingSystem: 'latn',
  })
    .format(scaled / 10 ** decimals)
    .replace(/[\u200e\u200f\u061c]/g, '')
    .replace('\u2212', '-');
}

/** 0–9 in the digits Arabic and Persian keyboards type. */
const easternDigit = /[\u0660-\u0669\u06f0-\u06f9]/g;

/**
 * Reads a typed number as a whole number of hundredths or thousandths, or undefined when it isn't
 * one. "1 249,50", "1.249,50" and "1,249.50" are the same in every language: the last mark is the
 * decimal one. Only "1,249" could be two things, so there the reader's language decides.
 */
export function parseNumber(typed: string, decimals: 2 | 3, locale: string): number | undefined {
  const text = typed
    .replace(easternDigit, (digit) => String((digit.codePointAt(0) ?? 0) & 0xf))
    // Spaces and apostrophes only ever separate thousands, and invisible direction marks nothing.
    .replace(/[\s'’\u200e\u200f\u061c]/g, '')
    .replace(/[\u2212\u2013]/g, '-')
    .replace(/\u066b/g, '.')
    .replace(/\u066c/g, '');
  const parts = /^(-?)([\d.,]*\d[\d.,]*)$/.exec(text);
  if (parts === null) return undefined;
  const [, sign, digits = ''] = parts;

  const marks = digits.replace(/\d/g, '');
  const last = marks.at(-1);
  let whole = digits;
  let fraction = '';
  if (last !== undefined) {
    const others = marks.slice(0, -1);
    const at = digits.lastIndexOf(last);
    const behind = digits.slice(at + 1);
    const grouping = new Intl.NumberFormat(locale)
      .formatToParts(1_234_567)
      .find((part) => part.type === 'group')?.value;
    // Twice the same mark, or once in the place and the role it has for thousands in this language.
    const readsAsThousands = /^[1-9]\d{0,2}[.,]\d{3}$/.test(digits) && last === grouping;
    const onlyThousands = others.includes(last) || readsAsThousands;
    if (!onlyThousands) {
      whole = digits.slice(0, at);
      fraction = behind;
    }
    // What's left of the marks separates thousands, so it's one kind, in its places.
    const groups = whole.split(/[.,]/);
    const kinds = new Set(whole.replace(/\d/g, ''));
    if (kinds.size > 1 || (!onlyThousands && kinds.has(last))) return undefined;
    if (groups.length > 1) {
      const [first = '', ...rest] = groups;
      if (!/^\d{1,3}$/.test(first) || rest.some((group) => group.length !== 3)) return undefined;
      whole = groups.join('');
    }
  }
  if (fraction.length > decimals) return undefined;
  const scaled = Number(`${whole === '' ? '0' : whole}${fraction.padEnd(decimals, '0')}`);
  if (!Number.isSafeInteger(scaled)) return undefined;
  return sign === '-' && scaled !== 0 ? -scaled : scaled;
}
