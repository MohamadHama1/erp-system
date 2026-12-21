// The company profile (SPEC-company §3), shared by the browser and the server so both check the
// same rules; the server has the final say (INP-1). Every ID and bank number goes through
// `jurisdiction`'s validators, so nothing here knows a country's rules (CLAUDE.md).
//
// The profile is one flat shape for both countries. The two countries' numbers share fields where
// `jurisdiction` does: `taxNumber` is the organisationsnummer or the Steuernummer, `vatNumber` the
// momsregistreringsnummer or the USt-IdNr., and `smallBusinessExempt` momsbefrielse or
// Kleinunternehmer. The other country's fields stay empty.
import { z } from 'zod';
import { germanStates } from '../jurisdiction/holidays.ts';
import { getJurisdiction } from '../jurisdiction/index.ts';
import type { CountryCode, GermanState, Validator } from '../jurisdiction/types.ts';
import { numberingPattern } from './numbering.ts';

export const legalForms = ['sole-trader', 'gbr', 'gmbh', 'ug', 'other'] as const;
export type LegalForm = (typeof legalForms)[number];

/** A UG is a GmbH in law (§ 5a GmbHG): both print their register details (§ 35a GmbHG). */
export function isGmbh(legalForm: LegalForm | null): boolean {
  return legalForm === 'gmbh' || legalForm === 'ug';
}

export const defaultPaymentTermsDays = 14;
export const maxPaymentTermsDays = 120;
export const maxDirectors = 10;

export interface CompanyProfile {
  name: string;
  street: string | null;
  street2: string | null;
  postalCode: string | null;
  city: string | null;
  paymentTermsDays: number;
  privacyContact: string | null;
  quoteNumbering: string;
  invoiceNumbering: string;
  taxNumber: string | null;
  vatNumber: string | null;
  smallBusinessExempt: boolean;
  /** Sweden. */
  fSkatt: boolean;
  /** Germany. */
  state: GermanState | null;
  legalForm: LegalForm | null;
  /** Germany, a GmbH or UG only. */
  seat: string | null;
  registerCourt: string | null;
  registerNumber: string | null;
  directors: string[];
  supervisoryChair: string | null;
  /** Sweden only. */
  bankgiro: string | null;
  plusgiro: string | null;
  iban: string | null;
  bic: string | null;
}

/** A new company's profile, before its page is first saved. */
export function emptyProfile(country: CountryCode, name: string): CompanyProfile {
  const { numbering } = getJurisdiction(country);
  return {
    name,
    street: null,
    street2: null,
    postalCode: null,
    city: null,
    paymentTermsDays: defaultPaymentTermsDays,
    privacyContact: null,
    quoteNumbering: numbering.quote,
    invoiceNumbering: numbering.invoice,
    taxNumber: null,
    vatNumber: null,
    smallBusinessExempt: false,
    fSkatt: false,
    state: null,
    legalForm: null,
    seat: null,
    registerCourt: null,
    registerNumber: null,
    directors: [],
    supervisoryChair: null,
    bankgiro: null,
    plusgiro: null,
    iban: null,
    bic: null,
  };
}

/** The bank fields: saved on their own, with a fresh 2FA code (§8). */
export const bankFields = ['bankgiro', 'plusgiro', 'iban', 'bic'] as const;
export type BankField = (typeof bankFields)[number];

/** Unicode's control characters (Cc), such as line breaks and NUL. */
const controlCharacter = /\p{Cc}/u;
const plain = (value: string) => !controlCharacter.test(value);

const requiredText = (max: number) => z.string().trim().min(1).max(max).refine(plain);

/** An optional text: an empty one is stored as nothing. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(plain)
    .nullable()
    .transform((value) => (value === '' ? null : value));

const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .nullable()
  .transform((value) => (value === '' || value === null ? null : value.toLowerCase()))
  .pipe(z.email().nullable());

/**
 * A number checked by one of `jurisdiction`'s validators and saved in its standard form. An empty
 * one is nothing. A refusal's message is the validator's reason code, never the input.
 */
function checked(validator: Validator) {
  return z
    .string()
    .max(64)
    .nullable()
    .transform((value, context) => {
      if (value === null || value.trim() === '') return null;
      const result = validator(value);
      if (result.ok) return result.normalized;
      context.issues.push({ code: 'custom', message: result.reason, input: '' });
      return z.NEVER;
    });
}

function commonDetails(country: CountryCode) {
  const { validators } = getJurisdiction(country);
  return {
    name: requiredText(100),
    street: optionalText(100),
    street2: optionalText(100),
    postalCode: checked(validators.postalCode),
    city: optionalText(60),
    paymentTermsDays: z.int().min(0).max(maxPaymentTermsDays),
    privacyContact: optionalEmail,
    quoteNumbering: numberingPattern,
    invoiceNumbering: numberingPattern,
    taxNumber: checked(validators.taxNumber),
    vatNumber: checked(validators.vatNumber),
    smallBusinessExempt: z.boolean(),
  };
}

/**
 * Sweden's details: everything but the bank details, the country and the logo. The VAT number must
 * be the org. number's (`SE` + its 10 digits + `01`), and with momsbefrielse on it isn't kept at
 * all, since an exempt company mustn't print one.
 */
export const swedishDetails = z
  .object({ ...commonDetails('SE'), fSkatt: z.boolean() })
  .strict()
  .superRefine((details, context) => {
    const { taxNumber, vatNumber } = details;
    if (details.smallBusinessExempt || taxNumber === null || vatNumber === null) return;
    if (vatNumber !== `SE${taxNumber.replace('-', '')}01`) {
      context.addIssue({ code: 'custom', path: ['vatNumber'], message: 'mismatch' });
    }
  })
  .transform((details) => ({
    ...details,
    vatNumber: details.smallBusinessExempt ? null : details.vatNumber,
  }));

/** Germany's details. The register details are kept for a GmbH or UG only. */
export const germanDetails = z
  .object({
    ...commonDetails('DE'),
    state: z.enum(germanStates).nullable(),
    legalForm: z.enum(legalForms).nullable(),
    seat: optionalText(60),
    registerCourt: optionalText(100),
    registerNumber: optionalText(40),
    directors: z.array(requiredText(100)).max(maxDirectors),
    supervisoryChair: optionalText(100),
  })
  .strict()
  .transform((details) =>
    isGmbh(details.legalForm)
      ? details
      : {
          ...details,
          seat: null,
          registerCourt: null,
          registerNumber: null,
          directors: [],
          supervisoryChair: null,
        },
  );

export const detailsBody = { SE: swedishDetails, DE: germanDetails } as const;
export type SwedishDetails = z.output<typeof swedishDetails>;
export type GermanDetails = z.output<typeof germanDetails>;

const se = getJurisdiction('SE').validators;
const de = getJurisdiction('DE').validators;

/** A validator a pack must have. Sweden's giro checks are optional in the type only. */
function present(validator: Validator | undefined): Validator {
  if (validator === undefined) throw new Error('A country pack is missing a validator.');
  return validator;
}

/** The bank details, per country. A BIC is kept only with an IBAN. */
export const bankBody = {
  SE: z
    .object({
      bankgiro: checked(present(se.bankgiro)),
      plusgiro: checked(present(se.plusgiro)),
      iban: checked(se.iban),
      bic: checked(se.bic),
    })
    .strict()
    .transform((bank) => ({ ...bank, bic: bank.iban === null ? null : bank.bic })),
  DE: z
    .object({ iban: checked(de.iban), bic: checked(de.bic) })
    .strict()
    .transform((bank) => ({ ...bank, bic: bank.iban === null ? null : bank.bic })),
} as const;

export const countryBody = z.object({ country: z.enum(['SE', 'DE']) }).strict();

export const companyParams = z.object({ workspace: z.string().min(3).max(40) }).strict();
