// "Ready to invoice" (SPEC-company §3.4): the required fields that are still empty. The settings
// page lists them, and `sales` (T43) asks the same function before it issues an invoice, so the two
// always agree. The fields the law needs come from `jurisdiction`'s invoice rules; the ones this
// module needs besides (the org. number, a bank account, the state, the legal form) are added here.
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
): Pick<InvoiceSituation, 'smallBusinessExempt' | 'fSkatt' | 'gmbh'> {
  return {
    smallBusinessExempt: profile.smallBusinessExempt,
    fSkatt: profile.fSkatt,
    gmbh: isGmbh(profile.legalForm),
  };
}

const empty = (value: string | null) => value === null || value.trim() === '';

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
  const need = (field: MissingField, isEmpty: boolean) => {
    if (isEmpty) missing.push(field);
  };

  if (needed.has('seller-name-address')) {
    need('name', empty(profile.name));
    need('street', empty(profile.street));
    need('postalCode', empty(profile.postalCode));
    need('city', empty(profile.city));
  }
  if (country === 'SE') {
    need('taxNumber', empty(profile.taxNumber));
    if (needed.has('seller-vat-number')) need('vatNumber', empty(profile.vatNumber));
  } else {
    need('state', profile.state === null);
    // § 14 Abs. 4 Nr. 2 UStG: either number will do.
    if (needed.has('seller-vat-number')) {
      need('taxIds', empty(profile.taxNumber) && empty(profile.vatNumber));
    }
    need('legalForm', profile.legalForm === null);
    if (needed.has('company-register-details')) {
      need('seat', empty(profile.seat));
      need('registerCourt', empty(profile.registerCourt));
      need('registerNumber', empty(profile.registerNumber));
      need('directors', profile.directors.length === 0);
    }
  }
  if (country === 'SE') {
    need('bankAccount', empty(profile.bankgiro) && empty(profile.plusgiro) && empty(profile.iban));
  } else {
    need('iban', empty(profile.iban));
  }
  return missing;
}
