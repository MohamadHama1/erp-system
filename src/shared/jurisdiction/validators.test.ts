// ID and bank-number checks (SPEC-jurisdiction §5). The valid numbers are official examples or
// numbers a public body publishes about itself (Skatteverket, Bankgirot), or are made up.
import { describe, expect, it } from 'vitest';
import type { Validation, ValidationFailure, Validator } from './types.ts';
import {
  validateBankgiro,
  validateBic,
  validateIban,
  validateGermanPostalCode,
  validateOrganisationsnummer,
  validatePlusgiro,
  validateSteuernummer,
  validateSwedishPostalCode,
  validateSwedishVatNumber,
  validateUstIdNr,
} from './validators.ts';

const valid = (normalized: string): Validation => ({ ok: true, normalized });
const invalid = (reason: ValidationFailure): Validation => ({ ok: false, reason });

/** Runs a table of `[input, expected]` cases against one validator. */
function check(validator: Validator, cases: readonly (readonly [string, Validation])[]) {
  it.each(cases)('%j', (input, expected) => {
    expect(validator(input)).toEqual(expected);
  });
}

describe('validateOrganisationsnummer (10 digits, Luhn)', () => {
  check(validateOrganisationsnummer, [
    ['202100-5448', valid('202100-5448')], // Skatteverket
    ['2021005448', valid('202100-5448')],
    [' 556047-3521 ', valid('556047-3521')], // Bankgirot
    // A sole trader's number is their personnummer (Open question 1). Day 00 means this one can't
    // be anyone's real number.
    ['850100-1237', valid('850100-1237')],
    ['202100-5449', invalid('check-digit')],
    ['202100-544', invalid('format')],
    ['20210-05448', invalid('format')],
    ['202100--5448', invalid('format')],
    ['202100 5448', invalid('format')],
    ['202100–5448', invalid('format')], // an en dash
    ['２０２１００５４４８', invalid('format')], // full-width digits
    ['', invalid('format')],
  ]);
});

describe('validateSwedishVatNumber (SE + organisationsnummer + 01)', () => {
  check(validateSwedishVatNumber, [
    ['SE202100544801', valid('SE202100544801')],
    ['se 202100-5448 01', valid('SE202100544801')],
    ['SE556047352101', valid('SE556047352101')], // Bankgirot
    ['SE202100544901', invalid('check-digit')],
    ['SE202100544802', invalid('format')],
    ['SE20210054480', invalid('format')],
    ['DE202100544801', invalid('format')],
    ['202100544801', invalid('format')],
  ]);
});

describe('validateUstIdNr (DE + 9 digits, format only)', () => {
  check(validateUstIdNr, [
    ['DE123456789', valid('DE123456789')],
    ['de 123 456 789', valid('DE123456789')],
    ['DE12345678', invalid('format')],
    ['DE1234567890', invalid('format')],
    ['AT123456789', invalid('format')],
    ['DEX23456789', invalid('format')],
  ]);
});

describe('validateSteuernummer (10–13 digits with / or spaces, format only)', () => {
  check(validateSteuernummer, [
    ['21/815/08150', valid('21/815/08150')], // kept as the Finanzamt writes it
    ['181/815/08155', valid('181/815/08155')],
    ['9181081508155', valid('9181081508155')], // the 13-digit federal form
    ['  21 815 08150 ', valid('21 815 08150')],
    ['123/456/789', invalid('length')],
    ['12345678901234', invalid('length')],
    ['21//815/08150', invalid('format')],
    ['/21/815/08150', invalid('format')],
    ['21-815-08150', invalid('format')],
    ['21/815/0815O', invalid('format')], // a letter O
  ]);
});

describe('validateIban (ISO 13616: length and mod-97)', () => {
  check(validateIban, [
    ['SE4550000000058398257466', valid('SE4550000000058398257466')], // SWIFT's sample
    ['se45 5000 0000 0583 9825 7466', valid('SE4550000000058398257466')],
    ['DE89370400440532013000', valid('DE89370400440532013000')], // SWIFT's sample
    ['DE89 3704 0044 0532 0130 00', valid('DE89370400440532013000')],
    ['GB82WEST12345698765432', valid('GB82WEST12345698765432')], // other countries are accepted
    ['DE89370400440532013001', invalid('check-digit')],
    ['DE98370400440532013000', invalid('check-digit')],
    ['DE00370400440532013000', invalid('check-digit')],
    ['SE455000000005839825746', invalid('length')], // 23 characters; Sweden has 24
    ['DE8937040044053201300', invalid('length')], // 21; Germany has 22
    ['DE89-3704-0044-0532-0130-00', invalid('format')],
    ['D189370400440532013000', invalid('format')],
    ['DE8937040044ß532013000', invalid('format')], // ß must not turn into SS
    ['DE89370', invalid('format')],
    ['', invalid('format')],
  ]);

  it('rejects check digits outside 02–98 even when the checksum works out', () => {
    // 99 and 02 leave the same remainder mod 97, so only the range rule catches 99.
    const iban = withCheckDigits(
      'DE',
      findBban((digits) => digits === '02'),
    );
    expect(validateIban(iban)).toEqual(valid(iban));
    expect(validateIban(`DE99${iban.slice(4)}`)).toEqual(invalid('check-digit'));
  });
});

describe('validateBic (ISO 9362: 8 or 11 characters)', () => {
  check(validateBic, [
    ['DEUTDEFF', valid('DEUTDEFF')],
    ['DEUTDEFF500', valid('DEUTDEFF500')],
    ['ndea se ss', valid('NDEASESS')],
    ['DEUTDEF', invalid('format')],
    ['DEUTDEFF50', invalid('format')],
    ['DEUTDEFF5000', invalid('format')],
    ['DEUT1EFF', invalid('format')], // the country part must be letters
    ['DEU_DEFF', invalid('format')],
  ]);
});

describe('validateBankgiro (7 or 8 digits, mod-10)', () => {
  check(validateBankgiro, [
    ['991-2346', valid('991-2346')], // Bankgirot's example 1
    ['9912346', valid('991-2346')],
    ['5555-5551', valid('5555-5551')], // Bankgirot's example 2
    ['55555551', valid('5555-5551')],
    ['160-9908', valid('160-9908')], // Bankgirot's own
    ['991-2345', invalid('check-digit')],
    ['99-12346', invalid('format')],
    ['991-23467', invalid('format')],
    ['99123', invalid('format')],
    ['123456789', invalid('format')],
  ]);
});

describe('validatePlusgiro (2–10 digits, mod-10)', () => {
  // Made up, with check digits from an independent Luhn calculation.
  check(validatePlusgiro, [
    ['123456-6', valid('123456-6')],
    ['12 34 56-6', valid('123456-6')],
    ['1234566', valid('123456-6')],
    ['4-2', valid('4-2')],
    ['28-1', valid('28-1')],
    ['4 78 56 34-9', valid('4785634-9')],
    ['987654321-7', valid('987654321-7')],
    ['123456-7', invalid('check-digit')],
    ['2', invalid('format')],
    ['1234567890-1', invalid('format')],
    ['12-34-56', invalid('format')],
    ['12a456-6', invalid('format')],
  ]);
});

describe('validateSwedishPostalCode (5 digits, written 123 45)', () => {
  check(validateSwedishPostalCode, [
    ['11122', valid('111 22')],
    ['111 22', valid('111 22')],
    [' 98499 ', valid('984 99')],
    ['1112', invalid('format')],
    ['111223', invalid('format')],
    ['111-22', invalid('format')],
    ['S-111 22', invalid('format')],
  ]);
});

describe('validateGermanPostalCode (5 digits)', () => {
  check(validateGermanPostalCode, [
    ['20095', valid('20095')],
    [' 01067 ', valid('01067')],
    ['2009', invalid('format')],
    ['200951', invalid('format')],
    ['D-20095', invalid('format')],
    ['2O095', invalid('format')],
  ]);
});

describe('every validator', () => {
  const validators = [
    validateOrganisationsnummer,
    validateSwedishVatNumber,
    validateUstIdNr,
    validateSteuernummer,
    validateIban,
    validateBic,
    validateBankgiro,
    validatePlusgiro,
    validateSwedishPostalCode,
    validateGermanPostalCode,
  ];
  const odd = ['', ' ', '\u0000', '😀'.repeat(50), '9'.repeat(10_000), '<script>', 'NaN'];

  it('returns a result instead of throwing, and only a reason code when it fails', () => {
    for (const validate of validators) {
      for (const input of odd) {
        const result = validate(input);
        expect(Object.keys(result).sort()).toEqual(['ok', 'reason']);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(['format', 'length', 'check-digit']).toContain(result.reason);
      }
    }
  });
});

// An independent IBAN check-digit calculation in BigInt, to build test numbers.
function withCheckDigits(country: string, bban: string): string {
  const numeric = [...`${bban}${country}00`]
    .map((char) => (char >= 'A' ? String(char.charCodeAt(0) - 55) : char))
    .join('');
  const checkDigits = 98n - (BigInt(numeric) % 97n);
  return `${country}${String(checkDigits).padStart(2, '0')}${bban}`;
}

function findBban(wanted: (checkDigits: string) => boolean): string {
  for (let n = 0; n < 1000; n++) {
    const bban = `3704004405320${String(n).padStart(5, '0')}`;
    if (wanted(withCheckDigits('DE', bban).slice(2, 4))) return bban;
  }
  throw new Error('No BBAN found');
}
