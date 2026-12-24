// The words a document prints, in the three languages it can be in (SPEC-sales §3, §4, T42). The
// page's preview uses them now, and the PDF from T44, so both say the same. What a country calls a
// company's numbers is in `jurisdiction` (`companyTerms`).
import type { InvoiceLanguage } from '../jurisdiction/types.ts';
import { formatQuantity } from './amounts.ts';
import type { Unit } from './lines.ts';

/** How numbers and dates are written in each. English is the UK's: 24 December 2026. */
export const documentLocales: Readonly<Record<InvoiceLanguage, string>> = {
  en: 'en-GB',
  sv: 'sv-SE',
  de: 'de-DE',
};

export interface DocumentWords {
  quote: string;
  number: string;
  date: string;
  validUntil: string;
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
}

export const documentWords: Readonly<Record<InvoiceLanguage, DocumentWords>> = {
  en: {
    quote: 'Quote',
    number: 'Quote number',
    date: 'Date',
    validUntil: 'Valid until',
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
  },
  sv: {
    quote: 'Offert',
    number: 'Offertnummer',
    date: 'Datum',
    validUntil: 'Giltig till och med',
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
  },
  de: {
    quote: 'Angebot',
    number: 'Angebotsnummer',
    date: 'Datum',
    validUntil: 'Gültig bis',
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
