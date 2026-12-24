// What a quote or an invoice prints about its two sides (SPEC-sales §3, §5, §8, T42, T43), worked
// out in one place: the page's preview, the copy a document keeps, and the PDF from T44 all show the
// same.
// - Bank accounts are on an invoice only: nothing is paid on a quote.
// - The contact person isn't either: the law asks for the buyer's name and address, no more (DB-5).
import { isGmbh, type BankField, type CompanyProfile } from '../company/profile.ts';
import type { Customer } from '../customers/customer.ts';
import { getJurisdiction } from '../jurisdiction/index.ts';
import type { CountryCode, InvoiceLanguage } from '../jurisdiction/types.ts';

interface PrintedAddress {
  name: string;
  street: string | null;
  street2: string | null;
  postalCode: string | null;
  city: string | null;
  /** ISO 3166-1, two letters. Printed when the two sides are in different countries. */
  country: string;
}

export type PrintedBuyer = PrintedAddress;

export interface PrintedSeller extends PrintedAddress {
  /** The organisationsnummer, or the Steuernummer of a company without a USt-IdNr. */
  taxNumber: string | null;
  vatNumber: string | null;
  /**
   * What a limited company has to say on every letter: an aktiebolag its seat (ABL 28 kap. 5 §), a
   * GmbH or UG its register too (§ 35a GmbHG). Null for any other.
   */
  register: {
    seat: string | null;
    court: string | null;
    number: string | null;
    directors: string[];
    supervisoryChair: string | null;
  } | null;
}

/** An invoice's: the same, and where to pay. */
export interface PrintedPayee extends PrintedSeller {
  bank: Pick<CompanyProfile, BankField>;
}

const noRegister = { court: null, number: null, directors: [], supervisoryChair: null };

export function printedSeller(country: CountryCode, profile: CompanyProfile): PrintedSeller {
  // An exempt company shows no VAT number (§5).
  const vatNumber = profile.smallBusinessExempt ? null : profile.vatNumber;
  // In Germany one of the two is enough, and the USt-IdNr. says less about its owner (DB-5).
  const taxNumber = country === 'DE' && vatNumber !== null ? null : profile.taxNumber;
  return {
    name: profile.name,
    street: profile.street,
    street2: profile.street2,
    postalCode: profile.postalCode,
    city: profile.city,
    country,
    taxNumber,
    vatNumber,
    register:
      profile.aktiebolag === true
        ? { seat: profile.seat, ...noRegister }
        : isGmbh(profile.legalForm)
          ? {
              seat: profile.seat,
              court: profile.registerCourt,
              number: profile.registerNumber,
              directors: profile.directors,
              supervisoryChair: profile.supervisoryChair,
            }
          : null,
  };
}

export function printedPayee(country: CountryCode, profile: CompanyProfile): PrintedPayee {
  const { bankgiro, plusgiro, iban, bic } = profile;
  return { ...printedSeller(country, profile), bank: { bankgiro, plusgiro, iban, bic } };
}

export function printedBuyer(
  customer: Pick<Customer, 'name' | 'street' | 'street2' | 'postalCode' | 'city' | 'country'>,
): PrintedBuyer {
  const { name, street, street2, postalCode, city, country } = customer;
  return { name, street, street2, postalCode, city, country };
}

/** The notes `jurisdiction` has for this company, in the document's language. */
export function printedNotes(
  country: CountryCode,
  profile: Pick<CompanyProfile, 'smallBusinessExempt' | 'fSkatt'>,
  language: InvoiceLanguage,
): string[] {
  const { smallBusinessExemptionNote, fSkattNote } = getJurisdiction(country).invoiceRules;
  return [
    ...(profile.smallBusinessExempt ? [smallBusinessExemptionNote.text[language]] : []),
    ...(profile.fSkatt && fSkattNote !== undefined ? [fSkattNote.text[language]] : []),
  ];
}
