// The company page's forms as typed text (SPEC-company §10), and the bodies they send. The page
// checks a body with the same schema the server uses (src/shared/company/profile.ts), so a field
// shows what's wrong before anything is sent, and the server's 422 reads the same way.
import type { ZodError } from 'zod';
import {
  bankBody,
  detailsBody,
  type CompanyProfile,
  type LegalForm,
} from '../../../shared/company/profile.ts';
import type { CountryCode, GermanState } from '../../../shared/jurisdiction/types.ts';

/** The details form (Company, Taxes, Numbers), as the inputs hold it. */
export interface DetailsDraft {
  name: string;
  street: string;
  street2: string;
  postalCode: string;
  city: string;
  paymentTermsDays: string;
  privacyContact: string;
  quoteNumbering: string;
  invoiceNumbering: string;
  taxNumber: string;
  vatNumber: string;
  smallBusinessExempt: boolean;
  fSkatt: boolean;
  state: GermanState | '';
  legalForm: LegalForm | '';
  seat: string;
  registerCourt: string;
  registerNumber: string;
  /** One name per line. */
  directors: string;
  supervisoryChair: string;
}

export interface BankDraft {
  bankgiro: string;
  plusgiro: string;
  iban: string;
  bic: string;
}

const text = (value: string | null) => value ?? '';

export function detailsDraftOf(profile: CompanyProfile): DetailsDraft {
  return {
    name: profile.name,
    street: text(profile.street),
    street2: text(profile.street2),
    postalCode: text(profile.postalCode),
    city: text(profile.city),
    paymentTermsDays: String(profile.paymentTermsDays),
    privacyContact: text(profile.privacyContact),
    quoteNumbering: profile.quoteNumbering,
    invoiceNumbering: profile.invoiceNumbering,
    taxNumber: text(profile.taxNumber),
    vatNumber: text(profile.vatNumber),
    smallBusinessExempt: profile.smallBusinessExempt,
    fSkatt: profile.fSkatt,
    state: profile.state ?? '',
    legalForm: profile.legalForm ?? '',
    seat: text(profile.seat),
    registerCourt: text(profile.registerCourt),
    registerNumber: text(profile.registerNumber),
    directors: profile.directors.join('\n'),
    supervisoryChair: text(profile.supervisoryChair),
  };
}

export function bankDraftOf(profile: CompanyProfile): BankDraft {
  return {
    bankgiro: text(profile.bankgiro),
    plusgiro: text(profile.plusgiro),
    iban: text(profile.iban),
    bic: text(profile.bic),
  };
}

/** A whole number of days, or NaN for anything else, which the schema refuses. */
function days(value: string): number {
  return /^\s*\d{1,4}\s*$/.test(value) ? Number(value) : Number.NaN;
}

/** The body the country's details schema takes: only that country's fields. */
export function detailsBodyOf(country: CountryCode, draft: DetailsDraft): object {
  const common = {
    name: draft.name,
    street: draft.street,
    street2: draft.street2,
    postalCode: draft.postalCode,
    city: draft.city,
    paymentTermsDays: days(draft.paymentTermsDays),
    privacyContact: draft.privacyContact,
    quoteNumbering: draft.quoteNumbering,
    invoiceNumbering: draft.invoiceNumbering,
    taxNumber: draft.taxNumber,
    vatNumber: draft.vatNumber,
    smallBusinessExempt: draft.smallBusinessExempt,
  };
  if (country === 'SE') return { ...common, fSkatt: draft.fSkatt };
  return {
    ...common,
    state: draft.state === '' ? null : draft.state,
    legalForm: draft.legalForm === '' ? null : draft.legalForm,
    seat: draft.seat,
    registerCourt: draft.registerCourt,
    registerNumber: draft.registerNumber,
    directors: draft.directors
      .split('\n')
      .map((name) => name.trim())
      .filter((name) => name !== ''),
    supervisoryChair: draft.supervisoryChair,
  };
}

export function bankBodyOf(country: CountryCode, draft: BankDraft): object {
  const { iban, bic } = draft;
  return country === 'SE'
    ? { bankgiro: draft.bankgiro, plusgiro: draft.plusgiro, iban, bic }
    : { iban, bic };
}

/** A reason our own checks give, such as `check-digit`; the same rule the server's 422 uses. */
const reasonCode = /^[a-z][a-z0-9-]{0,31}$/;

/** What's wrong with each field, by its name: the first problem only. */
export type FieldCodes = Partial<Record<string, string>>;

export function fieldCodesOf(error: ZodError): FieldCodes {
  const codes: FieldCodes = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? 'form');
    const code =
      issue.code === 'custom' && reasonCode.test(issue.message) ? issue.message : issue.code;
    codes[field] ??= code;
  }
  return codes;
}

/** The server's 422 fields, `{ "body.iban": "check-digit" }`, by field name. */
export function fieldCodesFromServer(fields: Readonly<Record<string, string>>): FieldCodes {
  const codes: FieldCodes = {};
  for (const [path, code] of Object.entries(fields)) {
    const field = path.startsWith('body.') ? path.slice(5).split('.')[0] : 'form';
    codes[field ?? 'form'] ??= code;
  }
  return codes;
}

/** Checks a body as the server will: the field codes, or none when it's fine. */
export function checkDetails(country: CountryCode, draft: DetailsDraft): FieldCodes | undefined {
  const result = detailsBody[country].safeParse(detailsBodyOf(country, draft));
  return result.success ? undefined : fieldCodesOf(result.error);
}

export function checkBank(country: CountryCode, draft: BankDraft): FieldCodes | undefined {
  const result = bankBody[country].safeParse(bankBodyOf(country, draft));
  return result.success ? undefined : fieldCodesOf(result.error);
}
