// The words a document prints, in the three languages it can be in (SPEC-sales §3, §4, T42). What a
// document says with them is in printout.ts, for its page and its PDF alike. What a country calls a
// company's numbers is in `jurisdiction` (`companyTerms`).
import type { InvoiceLanguage } from '../jurisdiction/types.ts';
import { formatQuantity } from './amounts.ts';
import type { Unit } from './lines.ts';
import type { PrintedPayee } from './printed.ts';

/** How numbers and dates are written in each. English is the UK's: 24 December 2026. */
export const documentLocales: Readonly<Record<InvoiceLanguage, string>> = {
  en: 'en-GB',
  sv: 'sv-SE',
  de: 'de-DE',
};

export interface DocumentWords {
  quote: string;
  quoteNumber: string;
  date: string;
  validUntil: string;
  invoice: string;
  invoiceNumber: string;
  invoiceDate: string;
  /** An invoice that cancels another one (§6). It names that one by its number and its date. */
  cancellation: string;
  cancels: string;
  ofDay: (number: string, day: string) => string;
  /** When it was delivered or done: on one day, or from one day to another. */
  supplyDay: string;
  supplyPeriod: string;
  paymentTerms: string;
  dueDate: string;
  /** What to write when paying: the invoice's number. */
  paymentReference: string;
  /** The customer's own, such as a project's name. */
  reference: string;
  description: string;
  quantity: string;
  unitPrice: string;
  vat: string;
  /** A line's, without VAT. */
  netAmount: string;
  /** The same for a company that charges none. */
  amount: string;
  net: string;
  /** The VAT of one rate: "VAT 25% on 7,624.00". */
  vatOn: (rate: string, net: string) => string;
  totalWithVat: string;
  total: string;
  /** At the foot of a PDF's pages: "Page 1 of 2". */
  pageOf: (page: number, pages: number) => string;
}

export const documentWords: Readonly<Record<InvoiceLanguage, DocumentWords>> = {
  en: {
    quote: 'Quote',
    quoteNumber: 'Quote number',
    date: 'Date',
    validUntil: 'Valid until',
    invoice: 'Invoice',
    invoiceNumber: 'Invoice number',
    invoiceDate: 'Invoice date',
    cancellation: 'Cancellation invoice',
    cancels: 'Cancels invoice',
    ofDay: (number, day) => `${number} of ${day}`,
    supplyDay: 'Date of supply',
    supplyPeriod: 'Period of supply',
    paymentTerms: 'Payment terms',
    dueDate: 'Due date',
    paymentReference: 'Payment reference',
    reference: 'Your reference',
    description: 'Description',
    quantity: 'Quantity',
    unitPrice: 'Unit price',
    vat: 'VAT',
    netAmount: 'Net amount',
    amount: 'Amount',
    net: 'Net total',
    vatOn: (rate, net) => `VAT ${rate} on ${net}`,
    totalWithVat: 'Total incl. VAT',
    total: 'Total',
    pageOf: (page, pages) => `Page ${page} of ${pages}`,
  },
  sv: {
    quote: 'Offert',
    quoteNumber: 'Offertnummer',
    date: 'Datum',
    validUntil: 'Giltig till och med',
    invoice: 'Faktura',
    invoiceNumber: 'Fakturanummer',
    invoiceDate: 'Fakturadatum',
    cancellation: 'Kreditfaktura',
    cancels: 'Krediterar faktura',
    ofDay: (number, day) => `${number} från den ${day}`,
    supplyDay: 'Leveransdatum',
    supplyPeriod: 'Leveransperiod',
    paymentTerms: 'Betalningsvillkor',
    dueDate: 'Förfallodatum',
    paymentReference: 'Betalningsreferens',
    reference: 'Er referens',
    description: 'Beskrivning',
    quantity: 'Antal',
    unitPrice: 'À-pris',
    vat: 'Moms',
    netAmount: 'Belopp exkl. moms',
    amount: 'Belopp',
    net: 'Summa exkl. moms',
    vatOn: (rate, net) => `Moms ${rate} på ${net}`,
    totalWithVat: 'Totalt inkl. moms',
    total: 'Totalt',
    pageOf: (page, pages) => `Sida ${page} av ${pages}`,
  },
  de: {
    quote: 'Angebot',
    quoteNumber: 'Angebotsnummer',
    date: 'Datum',
    validUntil: 'Gültig bis',
    invoice: 'Rechnung',
    invoiceNumber: 'Rechnungsnummer',
    invoiceDate: 'Rechnungsdatum',
    // Never "Gutschrift": in VAT law that's an invoice the buyer writes (§ 14 Abs. 2 UStG).
    cancellation: 'Stornorechnung',
    cancels: 'Storno zu Rechnung',
    ofDay: (number, day) => `${number} vom ${day}`,
    supplyDay: 'Leistungsdatum',
    supplyPeriod: 'Leistungszeitraum',
    paymentTerms: 'Zahlungsziel',
    dueDate: 'Fällig am',
    paymentReference: 'Verwendungszweck',
    reference: 'Ihre Referenz',
    description: 'Beschreibung',
    quantity: 'Menge',
    unitPrice: 'Einzelpreis',
    vat: 'USt.',
    netAmount: 'Nettobetrag',
    amount: 'Betrag',
    net: 'Summe netto',
    vatOn: (rate, net) => `USt. ${rate} auf ${net}`,
    totalWithVat: 'Gesamtbetrag inkl. USt.',
    total: 'Gesamtbetrag',
    pageOf: (page, pages) => `Seite ${page} von ${pages}`,
  },
};

/** One, and any other number of them. */
type Counted = readonly [one: string, other: string];
const same = (word: string): Counted => [word, word];

const measures = {
  km: same('km'),
  m: same('m'),
  m2: same('m²'),
  kg: same('kg'),
} as const;

const unitWords: Readonly<Record<InvoiceLanguage, Readonly<Record<Unit, Counted>>>> = {
  en: {
    ...measures,
    piece: ['pc', 'pcs'],
    hour: same('h'),
    day: ['day', 'days'],
    week: ['week', 'weeks'],
    month: ['month', 'months'],
    litre: ['litre', 'litres'],
    flat: same('flat rate'),
  },
  sv: {
    ...measures,
    piece: same('st'),
    hour: same('tim'),
    day: ['dag', 'dagar'],
    week: ['vecka', 'veckor'],
    month: ['månad', 'månader'],
    litre: same('liter'),
    flat: same('fast pris'),
  },
  de: {
    ...measures,
    piece: same('Stk.'),
    hour: same('Std.'),
    day: ['Tag', 'Tage'],
    week: ['Woche', 'Wochen'],
    month: ['Monat', 'Monate'],
    litre: same('Liter'),
    flat: same('pauschal'),
  },
};

/** How many of what, as the document prints it: "7.5 h", "3 Tage". */
export function quantityText(quantity: number, unit: Unit, language: InvoiceLanguage): string {
  const locale = documentLocales[language];
  const [one, other] = unitWords[language][unit];
  const isOne = new Intl.PluralRules(locale).select(quantity / 1000) === 'one';
  // A no-break space, so the number never stands alone at the end of a line.
  return `${formatQuantity(quantity, locale)}\u00a0${isOne ? one : other}`;
}

const longDate = (language: InvoiceLanguage) =>
  new Intl.DateTimeFormat(documentLocales[language], { dateStyle: 'long', timeZone: 'UTC' });
const midnight = (day: string) => new Date(`${day}T00:00:00Z`);

/** A day as the document writes it: "24 December 2026". */
export const dayText = (day: string, language: InvoiceLanguage): string =>
  longDate(language).format(midnight(day));

/** The days it was delivered or done, as the document writes them: "1–18 December 2026". */
export const periodText = (from: string, to: string, language: InvoiceLanguage): string =>
  longDate(language).formatRange(midnight(from), midnight(to));

const dayWords: Readonly<Record<InvoiceLanguage, { none: string; one: string; other: string }>> = {
  en: { none: 'Due at once', one: 'day', other: 'days' },
  sv: { none: 'Betalas direkt', one: 'dag', other: 'dagar' },
  de: { none: 'Sofort fällig', one: 'Tag', other: 'Tage' },
};

/** How long the customer has to pay: "30 days". */
export function termsText(days: number, language: InvoiceLanguage): string {
  const { none, one, other } = dayWords[language];
  return days === 0 ? none : `${days}\u00a0${days === 1 ? one : other}`;
}

/** The accounts to pay to, by the names banks use in every language. An IBAN is in groups of four. */
export function bankText({
  bankgiro,
  plusgiro,
  iban,
  bic,
}: PrintedPayee['bank']): (readonly [name: string, account: string])[] {
  const accounts = [
    ['Bankgiro', bankgiro],
    ['Plusgiro', plusgiro],
    ['IBAN', iban?.replace(/(.{4})(?=.)/g, '$1 ') ?? null],
    ['BIC', bic],
  ] as const;
  return accounts.flatMap(([name, account]) => (account === null ? [] : [[name, account]]));
}
