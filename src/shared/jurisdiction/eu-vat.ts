// VAT numbers from the whole EU (SPEC-customers §5, T32): a company in Malmö also sells to one in
// Copenhagen. The formats are the European Commission's own table. Sweden's and Germany's numbers
// keep their packs' checks.
// - The format only: passing means a number is well formed, not that it exists. Asking VIES would
//   send customers' numbers to an outside service.
// - The table is by ISO country, since that's what an address has. Two differ from their numbers'
//   first letters: Greece writes EL, and the United Kingdom has XI, for Northern Ireland alone.
import type { Source, Validation, Validator } from './types.ts';
import { validateSwedishVatNumber, validateUstIdNr } from './validators.ts';

export const euVatSource: Source = {
  title: 'European Commission: VIES FAQ, Question 11, VAT identification number structure',
  url: 'https://ec.europa.eu/taxation_customs/vies/#/faq',
  checked: '2026-12-22',
};

interface EuVatFormat {
  /** The number's first two letters. */
  readonly prefix: string;
  /** What follows them, or the country's own check of the whole number. */
  readonly rest: RegExp | Validator;
  /** A made-up number in this format, for the form's hint. */
  readonly example: string;
}

/** A letter or digit is `[A-Z0-9]`; the table's S, which can also be + or *, is `[A-Z0-9+*]`. */
const formats: Readonly<Record<string, EuVatFormat>> = {
  AT: { prefix: 'AT', rest: /^U\d{8}$/, example: 'ATU12345678' },
  BE: { prefix: 'BE', rest: /^[01]\d{9}$/, example: 'BE0123456789' },
  BG: { prefix: 'BG', rest: /^\d{9,10}$/, example: 'BG123456789' },
  CY: { prefix: 'CY', rest: /^\d{8}[A-Z]$/, example: 'CY12345678L' },
  CZ: { prefix: 'CZ', rest: /^\d{8,10}$/, example: 'CZ12345678' },
  DE: { prefix: 'DE', rest: validateUstIdNr, example: 'DE123456789' },
  DK: { prefix: 'DK', rest: /^\d{8}$/, example: 'DK12345678' },
  EE: { prefix: 'EE', rest: /^\d{9}$/, example: 'EE123456789' },
  // The first and last can each be a letter or a digit, but not both a digit.
  ES: { prefix: 'ES', rest: /^(?:[A-Z]\d{7}[A-Z0-9]|\d{8}[A-Z])$/, example: 'ESB12345678' },
  FI: { prefix: 'FI', rest: /^\d{8}$/, example: 'FI12345678' },
  FR: { prefix: 'FR', rest: /^[A-Z0-9]{2}\d{9}$/, example: 'FR12345678901' },
  GB: { prefix: 'XI', rest: /^(?:\d{9}|\d{12}|(?:GD|HA)\d{3})$/, example: 'XI123456789' },
  GR: { prefix: 'EL', rest: /^\d{9}$/, example: 'EL123456789' },
  HR: { prefix: 'HR', rest: /^\d{11}$/, example: 'HR12345678901' },
  HU: { prefix: 'HU', rest: /^\d{8}$/, example: 'HU12345678' },
  IE: {
    prefix: 'IE',
    rest: /^(?:\d[A-Z0-9+*]\d{5}[A-Z]|\d{7}[A-Z]{2})$/,
    example: 'IE1234567WA',
  },
  IT: { prefix: 'IT', rest: /^\d{11}$/, example: 'IT12345678901' },
  LT: { prefix: 'LT', rest: /^(?:\d{9}|\d{12})$/, example: 'LT123456789' },
  LU: { prefix: 'LU', rest: /^\d{8}$/, example: 'LU12345678' },
  LV: { prefix: 'LV', rest: /^\d{11}$/, example: 'LV12345678901' },
  MT: { prefix: 'MT', rest: /^\d{8}$/, example: 'MT12345678' },
  NL: { prefix: 'NL', rest: /^[A-Z0-9+*]{12}$/, example: 'NL123456789B01' },
  PL: { prefix: 'PL', rest: /^\d{10}$/, example: 'PL1234567890' },
  PT: { prefix: 'PT', rest: /^\d{9}$/, example: 'PT123456789' },
  RO: { prefix: 'RO', rest: /^\d{2,10}$/, example: 'RO12345678' },
  // Day 00 (850100): a number no person or company can have.
  SE: { prefix: 'SE', rest: validateSwedishVatNumber, example: 'SE850100123701' },
  SI: { prefix: 'SI', rest: /^\d{8}$/, example: 'SI12345678' },
  SK: { prefix: 'SK', rest: /^\d{10}$/, example: 'SK1234567890' },
};

const byPrefix = new Map(Object.values(formats).map((format) => [format.prefix, format]));

/** Any EU country's VAT number, in its standard form: capitals, with no spaces, dots or hyphens. */
export function validateEuVatNumber(input: string): Validation {
  const number = input
    .replace(/[\s.-]+/g, '')
    // ASCII letters only, so no other letter turns into Latin (ß → SS).
    .replace(/[a-z]+/g, (letters) => letters.toUpperCase());
  const format = byPrefix.get(number.slice(0, 2));
  if (format === undefined) return { ok: false, reason: 'format' };
  if (typeof format.rest === 'function') return format.rest(number);
  return format.rest.test(number.slice(2))
    ? { ok: true, normalized: number }
    : { ok: false, reason: 'format' };
}

/**
 * A made-up VAT number as companies in `country` (an ISO code) write it, or undefined where there's
 * no EU VAT number. It decides whether a customer's form has the field at all.
 */
export function euVatExample(country: string): string | undefined {
  return Object.hasOwn(formats, country) ? formats[country]?.example : undefined;
}
