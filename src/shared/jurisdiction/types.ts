// The contract every country pack implements (SPEC-jurisdiction §2). Adding a country means adding
// one pack that satisfies `Jurisdiction`, and TypeScript reports anything it's missing (§10).
// T13 covers currency, time zone and VAT, and T14 the validators. Holidays, invoice rules, leave,
// retention and legal pages join the interface in T15–T16.

export type CountryCode = 'SE' | 'DE';

/** A calendar date written `YYYY-MM-DD`. Functions check the format at runtime too (dated.ts). */
export type IsoDate = `${number}-${number}-${number}`;

/** The official page a value comes from, and the day someone last checked it. */
export interface Source {
  readonly title: string;
  readonly url: string;
  readonly checked: IsoDate;
}

/**
 * A value the law can change. A change of law is a new entry, not an edit, so an old invoice keeps
 * the rule it was issued under (§9).
 */
export interface Dated<T> {
  readonly value: T;
  /** The first day it applies. */
  readonly validFrom: IsoDate;
  /** The last day it applies. Missing means until further notice. */
  readonly validTo?: IsoDate;
  readonly source: Source;
}

/**
 * Which rate a line uses. The id stays the same when the law changes the percentage, so a line of
 * food gets 12% or 6% from its invoice date alone.
 */
export type VatRateId = 'standard' | 'reduced' | 'reduced-low' | 'food' | 'exempt';

export interface VatRate {
  readonly id: VatRateId;
  /** The rate in basis points: 25% is 2500. */
  readonly basisPoints: number;
}

/** Turnover limits for the small-business VAT exemption, in the currency's minor units. */
export interface SmallBusinessExemption {
  /** The most this year's turnover may reach. */
  readonly currentYearLimit: number;
  /** The most each of the previous years' turnover may have reached. */
  readonly previousYearLimit: number;
  /** How many previous years are counted. */
  readonly previousYears: number;
}

export interface VatRules {
  /** Every rate the pack knows, past and present, each with its dates and source. */
  readonly rateTable: readonly Dated<VatRate>[];
  /** The rates in force on that date. */
  rates(on: IsoDate): VatRate[];
  /** The rate with that id in force on that date, or undefined when there is none. */
  rate(id: VatRateId, on: IsoDate): VatRate | undefined;
  readonly smallBusinessExemption: readonly Dated<SmallBusinessExemption>[];
}

/** Why a number isn't valid. A code, so the reason never repeats the input (§5). */
export type ValidationFailure = 'format' | 'length' | 'check-digit';

/** A valid number comes back in its standard written form. */
export type Validation =
  | { readonly ok: true; readonly normalized: string }
  | { readonly ok: false; readonly reason: ValidationFailure };

/** Checks a number. It never throws. */
export type Validator = (input: string) => Validation;

/** The checks for the numbers a company in the country gives (§5). */
export interface Validators {
  /**
   * The number the tax office knows the company by: the organisationsnummer in Sweden (Luhn), and
   * the Steuernummer in Germany (format only).
   */
  readonly taxNumber: Validator;
  /** The VAT number: the momsregistreringsnummer in Sweden, the USt-IdNr. in Germany (format only). */
  readonly vatNumber: Validator;
  /** Bankgiro, in Sweden. Germany has no giro system, so its pack has none. Plusgiro isn't checked. */
  readonly bankgiro?: Validator;
  /** Any country's IBAN, and any BIC: both are international standards. */
  readonly iban: Validator;
  readonly bic: Validator;
}

export interface Jurisdiction {
  readonly code: CountryCode;
  readonly currency: { readonly code: 'SEK' | 'EUR'; readonly minorUnits: 2 };
  readonly timeZone: 'Europe/Stockholm' | 'Europe/Berlin';
  readonly vat: VatRules;
  readonly validators: Validators;
}
