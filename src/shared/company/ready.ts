// "Ready to invoice" (SPEC-company §3.4): the required fields that are still empty. The settings
// page lists them, and `sales` (T43) asks the same function before it issues an invoice, so the two
// always agree. The fields the law needs come from `jurisdiction`'s invoice rules; the ones this
// module needs besides (the org. number, a bank account, the state, the legal form) are added here.
// A quote needs less (`missingForQuotes`, SPEC-sales §3): the name, the address, and what the legal form
// has to print on every letter.
import { getJurisdiction } from '../jurisdiction/index.ts';
import type { CountryCode, InvoiceSituation } from '../jurisdiction/types.ts';
import { isGmbh, type CompanyProfile } from './profile.ts';

/**
 * A missing field, by the name of the form field it links to. `taxIds` is "a Steuernummer or a
 * USt-IdNr.", and `bankAccount` is "a Bankgiro, Plusgiro or IBAN".
 */
export type MissingField =
  | 'name'
  | 'street'
  | 'postalCode'
  | 'city'
  | 'taxNumber'
  | 'vatNumber'
  | 'taxIds'
  | 'state'
  | 'aktiebolag'
  | 'legalForm'
  | 'seat'
  | 'registerCourt'
  | 'registerNumber'
  | 'directors'
  | 'bankAccount'
  | 'iban';

/** The parts of an invoice's situation that the company decides. */
export function companySituation(
  profile: CompanyProfile,
): Pick<InvoiceSituation, 'smallBusinessExempt' | 'fSkatt' | 'aktiebolag' | 'gmbh'> {
  return {
    smallBusinessExempt: profile.smallBusinessExempt,
    fSkatt: profile.fSkatt,
    aktiebolag: profile.aktiebolag === true,
    gmbh: isGmbh(profile.legalForm),
  };
}

const empty = (value: string | null) => value === null || value.trim() === '';

const needIn = (missing: MissingField[]) => (field: MissingField, isEmpty: boolean) => {
  if (isEmpty) missing.push(field);
};

const missingAddress = (profile: CompanyProfile): MissingField[] =>
  (['name', 'street', 'postalCode', 'city'] as const).filter((field) => empty(profile[field]));

/** A GmbH's or UG's, on every business letter (§ 35a GmbHG). */
const missingRegister = (profile: CompanyProfile): MissingField[] => [
  ...(['seat', 'registerCourt', 'registerNumber'] as const).filter((field) =>
    empty(profile[field]),
  ),
  ...(profile.directors.length === 0 ? (['directors'] as const) : []),
];

/** What has to be filled in before a quote can be sent, in the page's order. */
export function missingForQuotes(country: CountryCode, profile: CompanyProfile): MissingField[] {
  const missing = missingAddress(profile);
  const need = needIn(missing);
  // Until a company says what it is, nobody knows what its letters have to say about it.
  if (country === 'SE') {
    // An aktiebolag's org. number and seat are on every letter (ABL 28 kap. 5 §).
    need('taxNumber', profile.aktiebolag === true && empty(profile.taxNumber));
    need('aktiebolag', profile.aktiebolag === null);
    need('seat', profile.aktiebolag === true && empty(profile.seat));
  } else {
    need('legalForm', profile.legalForm === null);
    if (isGmbh(profile.legalForm)) missing.push(...missingRegister(profile));
  }
  return missing;
}

/** The required fields still empty, in the page's order. An empty list means ready to invoice. */
export function missingForInvoicing(country: CountryCode, profile: CompanyProfile): MissingField[] {
  const situation: InvoiceSituation = {
    ...companySituation(profile),
    hasExemptLines: false,
    supplyDateDiffers: false,
  };
  const needed = new Set(
    getJurisdiction(country)
      .invoiceRules.fieldsFor(situation)
      .map((field) => field.id),
  );
  const missing: MissingField[] = [];
  const need = needIn(missing);

  if (needed.has('seller-name-address')) missing.push(...missingAddress(profile));
  if (country === 'SE') {
    need('taxNumber', empty(profile.taxNumber));
    if (needed.has('seller-vat-number')) need('vatNumber', empty(profile.vatNumber));
    need('aktiebolag', profile.aktiebolag === null);
    if (needed.has('company-seat')) need('seat', empty(profile.seat));
  } else {
    need('state', profile.state === null);
    // § 14 Abs. 4 Nr. 2 UStG: either number will do.
    if (needed.has('seller-vat-number')) {
      need('taxIds', empty(profile.taxNumber) && empty(profile.vatNumber));
    }
    need('legalForm', profile.legalForm === null);
    if (needed.has('company-register-details')) missing.push(...missingRegister(profile));
  }
  if (country === 'SE') {
    need('bankAccount', empty(profile.bankgiro) && empty(profile.plusgiro) && empty(profile.iban));
  } else {
    need('iban', empty(profile.iban));
  }
  return missing;
}
