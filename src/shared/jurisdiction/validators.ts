// ID and bank-number checks (SPEC-jurisdiction §5). Each returns the number in its standard
// written form, or a reason code. None throws, and no reason repeats the input: an
// organisationsnummer can be a sole trader's personnummer, which is personal data.
// Inputs reach these after Zod has capped their length (INP-1); every check is linear.
import type { Validation, ValidationFailure } from './types.ts';

const fail = (reason: ValidationFailure): Validation => ({ ok: false, reason });
const pass = (normalized: string): Validation => ({ ok: true, normalized });

/** Removes whitespace and upper-cases ASCII letters only, so no other letter turns into Latin (ß → SS). */
function compact(input: string): string {
  return input.replace(/\s+/g, '').replace(/[a-z]+/g, (letters) => letters.toUpperCase());
}

/**
 * The mod-10 (Luhn) check: the last digit is the check digit, and the digits before it are
 * weighted 2, 1, 2, … from the right, with two-digit products added up (Bankgirot, 10-modul).
 */
function passesMod10(digits: string): boolean {
  let sum = 0;
  for (let i = digits.length - 2, weight = 2; i >= 0; i--, weight = 3 - weight) {
    const product = Number(digits[i]) * weight;
    sum += product > 9 ? product - 9 : product;
  }
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

const organisationsnummerPattern = /^\d{6}-?\d{4}$/;

/**
 * Organisationsnummer: 10 digits, with an optional hyphen after the 6th, and a Luhn check digit
 * (Skatteverket). The 3rd digit is 2 or more for a legal entity, but a sole trader's number is
 * their personnummer, and sole traders are allowed (Open question 1), so any 3rd digit passes.
 */
export function validateOrganisationsnummer(input: string): Validation {
  const trimmed = input.trim();
  if (!organisationsnummerPattern.test(trimmed)) return fail('format');
  const digits = trimmed.replace('-', '');
  if (!passesMod10(digits)) return fail('check-digit');
  return pass(`${digits.slice(0, 6)}-${digits.slice(6)}`);
}

const swedishVatPattern = /^SE\d{10}01$/;

/** Momsregistreringsnummer: SE, a valid organisationsnummer, then 01 (14 characters). */
export function validateSwedishVatNumber(input: string): Validation {
  const number = compact(input).replaceAll('-', '');
  if (!swedishVatPattern.test(number)) return fail('format');
  if (!passesMod10(number.slice(2, 12))) return fail('check-digit');
  return pass(number);
}

const ustIdNrPattern = /^DE\d{9}$/;

/**
 * USt-IdNr.: DE and 9 digits. Format only: the BZSt publishes the format but not the check-digit
 * method, so none is applied.
 */
export function validateUstIdNr(input: string): Validation {
  const number = compact(input);
  return ustIdNrPattern.test(number) ? pass(number) : fail('format');
}

// Groups of digits with one slash or space between them, as each state's Finanzamt writes them.
const steuernummerPattern = /^\d+(?:[ /]\d+)*$/;

/**
 * Steuernummer: 10 to 13 digits, in the state's own grouping. Format only, because the check
 * differs by state. It's kept as written, since invoices print it that way.
 */
export function validateSteuernummer(input: string): Validation {
  const trimmed = input.trim();
  if (!steuernummerPattern.test(trimmed)) return fail('format');
  const digitCount = trimmed.replace(/\D/g, '').length;
  if (digitCount < 10 || digitCount > 13) return fail('length');
  return pass(trimmed);
}

// Country code, check digits, and a BBAN of 11 to 30 letters and digits (ISO 13616: 15 to 34 in all).
const ibanPattern = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

/**
 * The exact length for the countries the app is built for (SWIFT IBAN registry). Other countries'
 * IBANs are accepted within ISO 13616's limits, and the checksum still catches typing errors.
 */
const ibanLengths = new Map([
  ['SE', 24],
  ['DE', 22],
]);

/** The remainder mod 97 of the IBAN with its first four characters moved to the end, A = 10 … Z = 35. */
function ibanRemainder(iban: string): number {
  let remainder = 0;
  for (const char of iban.slice(4) + iban.slice(0, 4)) {
    remainder =
      char >= 'A'
        ? (remainder * 100 + char.charCodeAt(0) - 55) % 97
        : (remainder * 10 + Number(char)) % 97;
  }
  return remainder;
}

/** IBAN (ISO 13616): the country's length, check digits 02–98, and remainder 1 mod 97. */
export function validateIban(input: string): Validation {
  const iban = compact(input);
  if (!ibanPattern.test(iban)) return fail('format');
  const length = ibanLengths.get(iban.slice(0, 2));
  if (length !== undefined && iban.length !== length) return fail('length');
  const checkDigits = Number(iban.slice(2, 4));
  if (checkDigits < 2 || checkDigits > 98 || ibanRemainder(iban) !== 1) return fail('check-digit');
  return pass(iban);
}

// Party prefix (4 letters or digits since ISO 9362:2014), country (2 letters), location (2), and an
// optional branch (3).
const bicPattern = /^[A-Z0-9]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/;

/** BIC (ISO 9362): 8 or 11 characters. */
export function validateBic(input: string): Validation {
  const bic = compact(input);
  return bicPattern.test(bic) ? pass(bic) : fail('format');
}

const bankgiroPattern = /^\d{3,4}-?\d{4}$/;

/** Bankgiro: 7 or 8 digits, with an optional hyphen before the last 4, and a mod-10 check digit. */
export function validateBankgiro(input: string): Validation {
  const trimmed = input.trim();
  if (!bankgiroPattern.test(trimmed)) return fail('format');
  const digits = trimmed.replace('-', '');
  if (!passesMod10(digits)) return fail('check-digit');
  return pass(`${digits.slice(0, -4)}-${digits.slice(-4)}`);
}

const plusgiroPattern = /^\d{1,9}-?\d$/;

/**
 * Plusgiro: up to 10 digits, the last a mod-10 check digit, often written in pairs with a hyphen
 * before it, like 12 34 56-6. Bankgirot's "Bankernas kontonummer" (2024-02-22), type 2, comment 3:
 * "Kontonumret består av upp till 10 siffror", checked "som regel" by 10-modul. Leading zeros don't
 * change a mod-10 sum, so the number's own digits are checked. A one-digit number is too short to
 * hold a check digit.
 */
export function validatePlusgiro(input: string): Validation {
  const compacted = input.replace(/\s+/g, '');
  if (!plusgiroPattern.test(compacted)) return fail('format');
  const digits = compacted.replace('-', '');
  if (!passesMod10(digits)) return fail('check-digit');
  return pass(`${digits.slice(0, -1)}-${digits.slice(-1)}`);
}

const postalCodePattern = /^\d{5}$/;

/**
 * A Swedish postal code: 5 digits, written with a space after the third, like 111 22 (PostNord,
 * "Postnummersystemet i Sverige").
 */
export function validateSwedishPostalCode(input: string): Validation {
  const digits = input.replace(/\s+/g, '');
  if (!postalCodePattern.test(digits)) return fail('format');
  return pass(`${digits.slice(0, 3)} ${digits.slice(3)}`);
}

/** A German Postleitzahl: 5 digits since 1993 (Deutsche Post, "25 Jahre fünfstellige Postleitzahlen"). */
export function validateGermanPostalCode(input: string): Validation {
  const digits = input.replace(/\s+/g, '');
  return postalCodePattern.test(digits) ? pass(digits) : fail('format');
}
