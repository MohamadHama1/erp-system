// What the company page's fields are called (SPEC-company §10): the local term, kept as the country
// writes it, or the field's name in the reader's language. Quotes and invoices use the same names
// for what's still missing (SPEC-sales §3, T42).
import type { TFunction } from 'i18next';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';

/** The local terms, written as each country writes them, in every language. */
const swedishTerms = [
  'taxNumber',
  'vatNumber',
  'smallBusinessExempt',
  'fSkatt',
  'aktiebolag',
  'seat',
  'bankgiro',
  'plusgiro',
] as const;
const germanTerms = [
  'taxNumber',
  'vatNumber',
  'smallBusinessExempt',
  'state',
  'legalForm',
  'seat',
  'registerCourt',
  'registerNumber',
  'directors',
  'supervisoryChair',
] as const;

/** The fields with the same name everywhere, translated. */
const plainFields = [
  'name',
  'street',
  'street2',
  'postalCode',
  'city',
  'paymentTermsDays',
  'privacyContact',
  'iban',
  'bic',
  'quoteNumbering',
  'invoiceNumbering',
] as const;

const oneOf = <T extends string>(all: readonly T[], field: string): T | undefined =>
  all.find((each) => each === field);

/** The local term for a field in the company's country, kept as the country writes it. */
export function termOf(t: TFunction, country: CountryCode, field: string): string | undefined {
  if (country === 'SE') {
    const term = oneOf(swedishTerms, field);
    return term && t(`company.terms.SE.${term}`);
  }
  const term = oneOf(germanTerms, field);
  return term && t(`company.terms.DE.${term}`);
}

/** What a local term means, in the reader's language. */
export function explanationOf(
  t: TFunction,
  country: CountryCode,
  field: string,
): string | undefined {
  if (country === 'SE') {
    const term = oneOf(swedishTerms, field);
    return term && t(`company.explain.SE.${term}`);
  }
  const term = oneOf(germanTerms, field);
  return term && t(`company.explain.DE.${term}`);
}

/** A field's label: the local term where there is one, otherwise its name in this language. */
export function fieldLabel(t: TFunction, country: CountryCode, field: string): string {
  const plain = oneOf(plainFields, field);
  return termOf(t, country, field) ?? (plain && t(`company.fields.${plain}`)) ?? field;
}
