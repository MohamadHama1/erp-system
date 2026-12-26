// The contract every country pack implements (SPEC-jurisdiction §2). Adding a country means adding
// one pack that satisfies `Jurisdiction`, and TypeScript reports anything it's missing (§10).
// T13 added currency, time zone and VAT, T14 the validators, T15 the holidays, T16 the invoice
// rules, leave, retention and legal pages, T27 postal codes, Plusgiro and number patterns, and T29
// the language and the data protection authorities (SPEC-privacy §8.2). T35 added the leave year,
// illness during leave and half days, and T50 the limits for receipts without the buyer's name.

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
 * food gets 12% or 6% from its last day of supply alone, which is the day both laws go by
 * (SPEC-sales §2).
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
  /**
   * The first day after `from`, and no later than `to`, on which that rate is another percentage
   * than on `from`. A supply that goes on across it needs an invoice for each side.
   */
  rateChange(id: VatRateId, from: IsoDate, to: IsoDate): IsoDate | undefined;
  readonly smallBusinessExemption: readonly Dated<SmallBusinessExemption>[];
  /**
   * The most a receipt may come to, VAT included and in minor units, for the VAT on it to be
   * deducted without the buyer's name on it (förenklad faktura, Kleinbetragsrechnung). From the first
   * day the pack knows VAT rates.
   */
  readonly simplifiedInvoiceLimits: readonly Dated<number>[];
  /** That limit on that date, or undefined before the pack's first one. */
  simplifiedInvoiceLimit(on: IsoDate): number | undefined;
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
  /** Bankgiro and Plusgiro, in Sweden. Germany has no giro system, so its pack has neither. */
  readonly bankgiro?: Validator;
  readonly plusgiro?: Validator;
  /** The postal code, in the form an address prints it. */
  readonly postalCode: Validator;
  /** Any country's IBAN, and any BIC: both are international standards. */
  readonly iban: Validator;
  readonly bic: Validator;
}

/** Germany's 16 federal states, by their usual two-letter codes. */
export type GermanState =
  | 'BW'
  | 'BY'
  | 'BE'
  | 'BB'
  | 'HB'
  | 'HH'
  | 'HE'
  | 'MV'
  | 'NI'
  | 'NW'
  | 'RP'
  | 'SL'
  | 'SN'
  | 'ST'
  | 'SH'
  | 'TH';

/** A day off, by a stable id that the app's four languages translate. */
export type HolidayId =
  | 'new-years-day'
  | 'epiphany'
  | 'womens-day'
  | 'good-friday'
  | 'easter-sunday'
  | 'easter-monday'
  | 'may-day'
  | 'liberation-day-2025'
  | 'ascension-day'
  | 'whit-sunday'
  | 'whit-monday'
  | 'national-day'
  | 'corpus-christi'
  | 'midsummer-eve'
  | 'midsummer-day'
  | 'uprising-anniversary-2028'
  | 'peace-festival'
  | 'assumption-day'
  | 'world-childrens-day'
  | 'german-unity-day'
  | 'reformation-day'
  | 'all-saints-day'
  | 'day-of-repentance'
  | 'christmas-eve'
  | 'christmas-day'
  | 'boxing-day'
  | 'new-years-eve';

export interface Holiday {
  readonly date: IsoDate;
  readonly id: HolidayId;
  /** The official name, in the country's language. */
  readonly name: string;
  /**
   * Where it applies: the whole country, the company's federal state, or only some towns in it
   * (those come back only when the company switches them on, §6).
   */
  readonly scope: 'national' | 'state' | 'some-municipalities';
  /** A public holiday in law, or (in Sweden) a day the law treats like one for annual leave. */
  readonly kind: 'public-holiday' | 'de-facto';
  readonly source: Source;
}

/** A day off in only some of a state's towns, which a company there switches on (§6). */
export type MunicipalHoliday = Pick<Holiday, 'id' | 'name'>;

export interface HolidayOptions {
  /** Germany: the company's federal state. Without one, only the nine days every state has. */
  readonly state?: GermanState;
  /** Sweden: count midsommarafton, julafton and nyårsafton as days off. On by default (§6). */
  readonly deFactoDaysOff?: boolean;
  /** Germany: the town-only days the company has switched on. Off by default (Open question 3). */
  readonly municipalDays?: readonly HolidayId[];
}

/** The languages an invoice can be issued in (§7). */
export type InvoiceLanguage = 'sv' | 'de' | 'en';

/** When a field the law lists must be on an invoice. */
export type InvoiceFieldCondition =
  | 'always'
  /** The seller is registered for VAT: it doesn't use the small-business exemption. */
  | 'vat-registered'
  /** The invoice charges VAT. */
  | 'vat-charged'
  /** A sale on it is exempt: by the small-business exemption, or a line at the exempt rate. */
  | 'exempt'
  | 'supply-date-differs'
  | 'has-f-skatt'
  | 'aktiebolag'
  | 'gmbh'
  /** Reverse charge, self-billing, margin schemes and the like, which V1 never issues (§13). */
  | 'not-in-v1';

export type InvoiceFieldId =
  | 'issue-date'
  | 'invoice-number'
  | 'seller-vat-number'
  | 'buyer-vat-number'
  | 'seller-name-address'
  | 'buyer-name-address'
  | 'goods-or-services'
  | 'supply-date'
  | 'net-per-rate'
  | 'vat-rate'
  | 'vat-amount'
  | 'self-billing-note'
  | 'exemption-note'
  | 'reverse-charge-note'
  | 'new-vehicle-details'
  | 'travel-margin-note'
  | 'margin-scheme-note'
  | 'buyer-retention-note'
  | 'f-skatt'
  | 'company-seat'
  | 'company-register-details';

export interface InvoiceField {
  readonly id: InvoiceFieldId;
  /** The paragraph it comes from, such as "ML 17 kap. 24 § 1". */
  readonly reference: string;
  /** The law's own wording. */
  readonly text: string;
  readonly when: InvoiceFieldCondition;
  readonly source: Source;
}

/** A note printed on an invoice, in every invoice language. */
export interface InvoiceNote {
  readonly text: Readonly<Record<InvoiceLanguage, string>>;
  /** The language whose wording comes from the official source; the others are translations. */
  readonly official: InvoiceLanguage;
  readonly source: Source;
}

/** The facts about one invoice that decide which fields it needs. */
export interface InvoiceSituation {
  readonly smallBusinessExempt: boolean;
  /** A line uses the exempt rate, so the invoice must say why there's no VAT on it. */
  readonly hasExemptLines: boolean;
  readonly supplyDateDiffers: boolean;
  /** Sweden: the company is approved for F-skatt. */
  readonly fSkatt?: boolean;
  /** Sweden: the company is an aktiebolag (ABL 28 kap. 5 §). */
  readonly aktiebolag?: boolean;
  /** Germany: the company is a GmbH (§ 35a GmbHG). */
  readonly gmbh?: boolean;
}

/** The facts that decide whether an invoice has to be a structured e-invoice. */
export interface EInvoiceSituation {
  readonly issuedOn: IsoDate;
  /** The last day of supply. */
  readonly suppliedOn: IsoDate;
  /** What it comes to with VAT, in minor units. */
  readonly total: number;
  readonly smallBusinessExempt: boolean;
  /** Every line is exempt from VAT. */
  readonly whollyExempt: boolean;
  readonly buyer: { readonly business: boolean; readonly country: string };
}

/** What the law says about an invoice that ought to be a structured e-invoice, and is a PDF. */
export interface EInvoiceNotice {
  /**
   * Whether a PDF will do: for now, only for a seller whose turnover the year before was within the
   * limit, or not any more.
   */
  readonly pdf: 'allowed' | 'small-sellers' | 'no-longer';
  /** The last day a PDF will do from anyone. */
  readonly allowedUntil: IsoDate;
  /** The last day it will do from a small seller. */
  readonly smallSellersUntil: IsoDate;
  /** A small seller's turnover the year before, at most, in minor units. */
  readonly turnoverLimit: number;
}

export interface EInvoiceRules {
  /** Undefined for an invoice that may be a PDF whenever it's issued. */
  noticeFor(invoice: EInvoiceSituation): EInvoiceNotice | undefined;
  readonly sources: readonly Source[];
}

export interface InvoiceRules {
  /** Every item the law lists, in its order, each with when it applies (§7). */
  readonly requiredFields: readonly InvoiceField[];
  /** The fields one invoice must carry. */
  fieldsFor(situation: InvoiceSituation): InvoiceField[];
  /** The note on every invoice while the company uses the small-business exemption. */
  readonly smallBusinessExemptionNote: InvoiceNote;
  /** Sweden: the F-skatt statement, for a company approved for F-skatt. */
  readonly fSkattNote?: InvoiceNote;
  /** Germany: when businesses have to send each other structured e-invoices (SPEC-sales §10). */
  readonly eInvoices?: EInvoiceRules;
}

/** A word in every language a document can be in. */
type InDocumentLanguages = Readonly<Record<InvoiceLanguage, string>>;

/** What quotes and invoices call the company's own numbers and details (SPEC-sales §3, §5). */
export interface CompanyTerms {
  readonly taxNumber: InDocumentLanguages;
  readonly vatNumber: InDocumentLanguages;
  /**
   * What a limited company prints on every letter: an aktiebolag its seat (ABL 28 kap. 5 §), and a
   * GmbH or UG its register too (§ 35a GmbHG).
   */
  readonly register: Readonly<
    Record<'seat', InDocumentLanguages> &
      Partial<Record<'court' | 'number' | 'directors' | 'supervisoryChair', InDocumentLanguages>>
  >;
}

/** A leave year, first and last day included. */
export interface LeaveYear {
  readonly start: IsoDate;
  readonly end: IsoDate;
}

/**
 * When days of illness during leave don't count as leave: once the employee asks for it without
 * delay, or for the days a doctor's certificate covers.
 */
export type IllnessCondition = 'asks-without-delay' | 'certificate';

/**
 * What the law says about days left at the end of a leave year: the paid ones above a number can be
 * saved for some years, or they carry over only for pressing reasons and for some months.
 */
export type CarryOver = { readonly source: Source } & (
  | { readonly rule: 'save-above'; readonly days: number; readonly years: number }
  | { readonly rule: 'pressing-reasons'; readonly months: number }
);

export interface LeaveRules {
  /** The legal minimum of paid leave days in a whole year. `workdaysPerWeek` is 1 to 7. */
  minimumDays(workdaysPerWeek: number): number;
  readonly source: Source;
  /** The leave year a day belongs to: 1 April to 31 March in Sweden, the calendar year in Germany. */
  yearOf(day: IsoDate): LeaveYear;
  readonly yearSource: Source;
  readonly firstYear: {
    /**
     * The leave in the leave year a job starts in, in half days, for someone who gets `yearly` half
     * days in a whole one. Both are whole numbers.
     */
    halfDays(yearly: number, startDate: IsoDate): number;
    readonly source: Source;
  };
  readonly carryOver: CarryOver;
  readonly illness: { readonly condition: IllnessCondition; readonly source: Source };
  /** Where the law counts leave in whole days: half days are then the company's own arrangement. */
  readonly wholeDays?: Source;
}

/** Vouchers are invoices and receipts; books are ledgers and annual accounts; the rest is correspondence. */
export type RecordType = 'vouchers' | 'books' | 'correspondence';

export interface RetentionRules {
  /** Whole years, counted from the end of the year the record belongs to (§8). */
  readonly years: Readonly<Record<RecordType, number>>;
  /**
   * The last day the app keeps a record made on `day` (SPEC-sales §11): the end of a year. It's never
   * earlier than the law asks, even where the law counts from a financial year the app can't know.
   */
  keepUntil(type: RecordType, day: IsoDate): IsoDate;
  readonly source: Source;
}

export interface LegalPage {
  /** Companies have no public pages in V1, so no Impressum either (SPEC-privacy §8, T29). */
  readonly id: 'privacy-notice';
  /** Its name in the country's language. */
  readonly name: string;
  readonly source: Source;
}

/** A data protection authority people can complain to (GDPR Art. 77), as its own pages give it. */
export interface SupervisoryAuthority {
  /** Its official name, in the country's language. */
  readonly name: string;
  /** One line each: the street or postbox, then the postcode and city. */
  readonly address: readonly string[];
  readonly url: string;
  readonly source: Source;
}

export interface DataProtection {
  /**
   * The authority a company's staff can complain to (SPEC-privacy §8.2): IMY in Sweden, the federal
   * state's in Germany. Undefined for a German company that hasn't said which state it's in.
   */
  authorityFor(state: GermanState | null): SupervisoryAuthority | undefined;
  /** The official list of the country's authorities, for when the state isn't known. */
  readonly directory: Source;
}

export interface Jurisdiction {
  readonly code: CountryCode;
  /** The country's language: the staff privacy notice's, beside English (SPEC-privacy §8.2). */
  readonly language: 'sv' | 'de';
  readonly currency: { readonly code: 'SEK' | 'EUR'; readonly minorUnits: 2 };
  readonly timeZone: 'Europe/Stockholm' | 'Europe/Berlin';
  readonly vat: VatRules;
  readonly validators: Validators;
  /** The company's days off in a year from 2023 on, in date order (§6). */
  holidays(year: number, options?: HolidayOptions): Holiday[];
  /** Whether some days off depend on the company's federal state, so it has to be known. */
  readonly holidaysByState: boolean;
  /** The days off a company in that state can switch on, because only some towns there have them. */
  municipalHolidays(state: GermanState | null): readonly MunicipalHoliday[];
  readonly invoiceRules: InvoiceRules;
  readonly companyTerms: CompanyTerms;
  readonly leave: LeaveRules;
  readonly retention: RetentionRules;
  /** The pages the company's public site must have (§8). */
  readonly legalPages: readonly LegalPage[];
  readonly dataProtection: DataProtection;
  /** The default number patterns for quotes and invoices (SPEC-company §5). */
  readonly numbering: NumberingDefaults;
}

/**
 * Number patterns: `{YYYY}` is the year, `{0001}` the counter, as wide as its digits, and the rest
 * is printed as it stands. These are conventions, not law: the law asks only for a unique number
 * in one or more series (ML 17 kap. 24 § 2, § 14 Abs. 4 Nr. 4 UStG).
 */
export interface NumberingDefaults {
  readonly quote: string;
  readonly invoice: string;
}
