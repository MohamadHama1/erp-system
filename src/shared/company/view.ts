// What the company settings page gets from the server (SPEC-company §10): the profile, decrypted,
// with what's still missing to invoice and what's locked.
import type { CountryCode } from '../jurisdiction/types.ts';
import type { CompanyProfile } from './profile.ts';
import type { MissingField } from './ready.ts';

export interface CompanyView {
  country: CountryCode;
  profile: CompanyProfile;
  /** The required fields still empty (`missingForInvoicing`): "Ready to invoice" until it's empty. */
  missing: MissingField[];
  /** True once the company has a quote or an invoice, drafts included (§7). */
  countryLocked: boolean;
  /** True once a document of the kind has been issued (§5). */
  numberingLocked: { quote: boolean; invoice: boolean };
  /** The next number each pattern makes this year, like `F-2027-0001`. */
  nextNumbers: { quote: string; invoice: string };
  /** The logo's version, for its address, or null without a logo. */
  logo: string | null;
  /** False for a logo a PDF can't hold (T44): quotes and invoices go out without it. */
  logoPrints: boolean;
}

export interface LogoSaved {
  logo: string;
  logoPrints: boolean;
}
