// Everything a quote or an invoice prints, word by word (SPEC-sales §6, §9, §16, T42 to T45): in its own
// language, with its dates and amounts written out. The page's preview and the PDF both draw this, so
// they can't say different things.
// - It's a fixed list. Who made or sent the document isn't on it, and neither is any ID (DB-5).
import { addressLines, countryName } from '../customers/address.ts';
import { getJurisdiction } from '../jurisdiction/index.ts';
import type { CountryCode, InvoiceLanguage, IsoDate } from '../jurisdiction/types.ts';
import { formatAmount, formatMoney, formatRate } from './amounts.ts';
import {
  bankText,
  dayText,
  documentLocales,
  documentWords,
  periodText,
  quantityText,
  termsText,
} from './document-text.ts';
import type { Invoice } from './invoice.ts';
import type { PrintedSeller } from './printed.ts';
import type { Quote } from './quote.ts';

/** What the document says about itself, term by term. */
export type Fact = readonly [term: string, value: string];

export interface PrintedLine {
  description: string;
  /** Why there's no VAT on it. */
  reason: string | null;
  quantity: string;
  unitPrice: string;
  /** Null on a document without VAT. */
  rate: string | null;
  net: string;
}

export interface Printout {
  language: InvoiceLanguage;
  title: string;
  /** Null for a draft. */
  number: string | null;
  seller: string;
  /** The buyer's name and address, as on an envelope. */
  buyer: string[];
  facts: Fact[];
  /** What the lines' columns are called, one for each a line has. */
  heads: string[];
  lines: PrintedLine[];
  /** The totals. The last one is what it comes to. */
  sums: Fact[];
  /** Where to pay, and the number to give with it. Nothing on a quote or a cancellation. */
  payment: Fact[];
  text: string | null;
  notes: string[];
  /** The seller's address, numbers and register, a column each, as at the foot of a letter. */
  foot: string[][];
}

type Common = Pick<
  Quote,
  | 'language'
  | 'number'
  | 'reference'
  | 'seller'
  | 'buyer'
  | 'lines'
  | 'totals'
  | 'smallBusinessExempt'
  | 'text'
  | 'notes'
>;
type PrintedQuote = Common & Pick<Quote, 'sentOn' | 'validUntil'>;
type PrintedInvoice = Common &
  Pick<
    Invoice,
    'seller' | 'issuedOn' | 'dueOn' | 'supplyFrom' | 'supplyTo' | 'paymentTermsDays' | 'cancels'
  >;

/** What a draft doesn't have yet. */
const none = '–';

export function quotePrintout(quote: PrintedQuote, country: CountryCode): Printout {
  const words = documentWords[quote.language];
  const day = dayIn(quote.language);
  return printout(quote, country, {
    title: words.quote,
    facts: [
      [words.quoteNumber, quote.number ?? none],
      [words.date, day(quote.sentOn)],
      [words.validUntil, day(quote.validUntil)],
      ...theirReference(quote),
    ],
    payment: [],
  });
}

export function invoicePrintout(invoice: PrintedInvoice, country: CountryCode): Printout {
  const { language, supplyFrom, supplyTo, paymentTermsDays, seller, cancels } = invoice;
  const words = documentWords[language];
  const day = dayIn(language);
  // Nobody pays a cancellation. A draft without an account has nothing to say either.
  const accounts = cancels === null ? bankText(seller.bank) : [];
  return printout(invoice, country, {
    title: cancels === null ? words.invoice : words.cancellation,
    facts: [
      [words.invoiceNumber, invoice.number ?? none],
      [words.invoiceDate, day(invoice.issuedOn)],
      ...(cancels === null
        ? []
        : [[words.cancels, words.ofDay(cancels.number, day(cancels.issuedOn))] as const]),
      supplyFrom === null || supplyTo === null || supplyFrom === supplyTo
        ? [words.supplyDay, day(supplyTo)]
        : [words.supplyPeriod, periodText(supplyFrom, supplyTo, language)],
      ...theirReference(invoice),
      ...(cancels === null
        ? [
            [words.paymentTerms, termsText(paymentTermsDays, language)] as const,
            [words.dueDate, day(invoice.dueOn)] as const,
          ]
        : []),
    ],
    payment:
      accounts.length === 0
        ? []
        : [...accounts, [words.paymentReference, invoice.number ?? none] as const],
  });
}

const dayIn = (language: InvoiceLanguage) => (day: IsoDate | null) =>
  day === null ? none : dayText(day, language);

const theirReference = ({ language, reference }: Common): Fact[] =>
  reference === null ? [] : [[documentWords[language].reference, reference]];

function printout(
  document: Common,
  country: CountryCode,
  own: Pick<Printout, 'title' | 'facts' | 'payment'>,
): Printout {
  const { language, number, seller, buyer, lines, totals, smallBusinessExempt, text, notes } =
    document;
  const words = documentWords[language];
  const locale = documentLocales[language];
  const amount = (minor: number | null) => (minor === null ? none : formatAmount(minor, locale));
  const rate = (basisPoints: number | null) =>
    basisPoints === null ? none : formatRate(basisPoints, locale);
  // The countries are printed when there are two of them (§5).
  const abroad = buyer !== null && buyer.country !== seller.country;
  const lineOfCountry = (code: string) => (abroad ? [countryName(code, locale)] : []);

  return {
    language,
    number,
    ...own,
    seller: seller.name,
    buyer:
      buyer === null
        ? [none]
        : [buyer.name, ...addressLines(buyer), ...lineOfCountry(buyer.country)],
    heads: smallBusinessExempt
      ? [words.description, words.quantity, words.unitPrice, words.amount]
      : [words.description, words.quantity, words.unitPrice, words.vat, words.netAmount],
    lines: lines.map((line) => ({
      description: line.description,
      reason: line.exemptReason,
      quantity: quantityText(line.quantity, line.unit, language),
      unitPrice: amount(line.unitPrice),
      rate: smallBusinessExempt ? null : rate(line.basisPoints),
      net: amount(line.net),
    })),
    sums:
      totals === null
        ? []
        : [
            ...(smallBusinessExempt
              ? []
              : [
                  [words.net, amount(totals.net)] as const,
                  ...totals.perRate.map(({ basisPoints, net, vat }): Fact => [
                    words.vatOn(rate(basisPoints), amount(net)),
                    amount(vat),
                  ]),
                ]),
            [
              smallBusinessExempt ? words.total : words.totalWithVat,
              formatMoney(totals.total, country, locale),
            ],
          ],
    text,
    notes,
    foot: [
      [seller.name, ...addressLines(seller), ...lineOfCountry(seller.country)],
      ...numbersOf(seller, country, language),
    ].filter((column) => column.length > 0),
  };
}

/** The company's numbers and what its register says, by the names its own country has for them. */
function numbersOf(
  seller: PrintedSeller,
  country: CountryCode,
  language: InvoiceLanguage,
): string[][] {
  const { taxNumber, vatNumber, register } = getJurisdiction(country).companyTerms;
  const numbers = [
    [taxNumber, seller.taxNumber],
    [vatNumber, seller.vatNumber],
  ] as const;
  const details = [
    [register?.seat, seller.register?.seat],
    [register?.court, seller.register?.court],
    [register?.number, seller.register?.number],
    [register?.directors, seller.register?.directors.join(', ')],
    [register?.supervisoryChair, seller.register?.supervisoryChair],
  ] as const;
  return [numbers, details].map((all) =>
    all.flatMap(([term, value]) =>
      term === undefined || value === undefined || value === null || value === ''
        ? []
        : [`${term[language]}: ${value}`],
    ),
  );
}
