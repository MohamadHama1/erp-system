// A quote or an invoice as the customer sees it (SPEC-sales §3, §5, §8, §16, T42, T43): in the
// document's own language, left to right whatever the page is in. A draft shows what it would print
// now, and one that's gone out its own copy. The words, amounts and dates come from the same code the
// PDF will use (T44).
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { formatAmount, formatMoney, formatRate } from '../../../shared/sales/amounts.ts';
import type { DocumentLine } from '../../../shared/sales/document.ts';
import {
  bankText,
  documentLocales,
  documentWords,
  periodText,
  quantityText,
  termsText,
} from '../../../shared/sales/document-text.ts';
import type { Invoice } from '../../../shared/sales/invoice.ts';
import type { PrintedBuyer } from '../../../shared/sales/printed.ts';
import type { Quote } from '../../../shared/sales/quote.ts';
import { formatDay } from '../../lib/dates.ts';
import { addressLines, countryName } from '../customers/format.ts';

/** What it says about itself, term by term. One without a value isn't printed. */
type Facts = readonly (readonly [term: string, value: string | null])[];

export function QuoteDocument({ quote, country }: { quote: Quote; country: CountryCode }) {
  const { t } = useTranslation();
  const words = documentWords[quote.language];
  const day = dayIn(quote.language);
  return (
    <SaleDocument
      document={quote}
      country={country}
      label={t('quotes.detail.document')}
      title={words.quote}
      facts={[
        [words.quoteNumber, quote.number ?? '–'],
        [words.date, day(quote.sentOn)],
        [words.validUntil, day(quote.validUntil)],
        [words.reference, quote.reference],
      ]}
    />
  );
}

export function InvoiceDocument({ invoice, country }: { invoice: Invoice; country: CountryCode }) {
  const { t } = useTranslation();
  const { language, supplyFrom, supplyTo, paymentTermsDays, seller } = invoice;
  const words = documentWords[language];
  const day = dayIn(language);
  const accounts = bankText(seller.bank);
  return (
    <SaleDocument
      document={invoice}
      country={country}
      label={t('invoices.detail.document')}
      title={words.invoice}
      facts={[
        [words.invoiceNumber, invoice.number ?? '–'],
        [words.invoiceDate, day(invoice.issuedOn)],
        supplyFrom === null || supplyTo === null || supplyFrom === supplyTo
          ? [words.supplyDay, day(supplyTo)]
          : [words.supplyPeriod, periodText(supplyFrom, supplyTo, language)],
        [words.reference, invoice.reference],
        [words.paymentTerms, termsText(paymentTermsDays, language)],
        [words.dueDate, day(invoice.dueOn)],
      ]}
      // Where to pay, and the number to give with it. A draft without an account has nothing to say.
      payment={
        accounts.length === 0 ? [] : [...accounts, [words.paymentReference, invoice.number ?? '–']]
      }
    />
  );
}

const dayIn = (language: Quote['language']) => (day: string | null) =>
  day === null ? '–' : formatDay(day, documentLocales[language]);

interface SaleDocumentProps {
  document: Pick<
    Quote,
    'language' | 'seller' | 'buyer' | 'lines' | 'totals' | 'smallBusinessExempt' | 'text' | 'notes'
  >;
  country: CountryCode;
  /** What the page calls it, in the reader's language. */
  label: string;
  title: string;
  facts: Facts;
  payment?: Facts;
}

function SaleDocument({
  document: { language, seller, buyer, lines, totals, smallBusinessExempt, text, notes },
  country,
  label,
  title,
  facts,
  payment = [],
}: SaleDocumentProps) {
  const words = documentWords[language];
  const locale = documentLocales[language];
  const amount = (minor: number | null) => (minor === null ? '–' : formatAmount(minor, locale));
  // The countries are printed when there are two of them (§5).
  const abroad = buyer !== null && buyer.country !== seller.country;
  const lineOfCountry = (code: string) => (abroad ? [countryName(code, locale)] : []);

  const lineHeads = smallBusinessExempt
    ? [words.description, words.quantity, words.unitPrice, words.amount]
    : [words.description, words.quantity, words.unitPrice, words.vat, words.netAmount];

  return (
    <section className="card sale-document" aria-label={label}>
      <div lang={language} dir="ltr">
        <header className="document-top">
          <p className="document-seller">{seller.name}</p>
          <p className="document-title">{title}</p>
        </header>

        <div className="document-parties">
          <Address buyer={buyer} country={buyer === null ? [] : lineOfCountry(buyer.country)} />
          <Terms facts={facts} className="document-facts" />
        </div>

        <table className="document-lines" role="table" data-exempt={smallBusinessExempt}>
          <thead role="rowgroup">
            <tr role="row">
              {lineHeads.map((head) => (
                <th key={head} role="columnheader" scope="col">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {lines.map((line, index) => (
              // The lines of a document that's shown never move, so their place names them.
              <tr key={index} role="row">
                <Description line={line} />
                <td role="cell">{quantityText(line.quantity, line.unit, language)}</td>
                <td role="cell" className="document-price">
                  {amount(line.unitPrice)}
                </td>
                {!smallBusinessExempt && (
                  <td role="cell">
                    {line.basisPoints === null ? '–' : formatRate(line.basisPoints, locale)}
                  </td>
                )}
                <td role="cell" className="document-net">
                  {amount(line.net)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {totals !== null && (
          <dl className="sale-totals document-totals">
            {!smallBusinessExempt && (
              <>
                <Sum term={words.net}>{amount(totals.net)}</Sum>
                {totals.perRate.map(({ basisPoints, net, vat }) => (
                  <Sum
                    key={basisPoints}
                    term={words.vatOn(formatRate(basisPoints, locale), amount(net))}
                  >
                    {amount(vat)}
                  </Sum>
                ))}
              </>
            )}
            <Sum term={smallBusinessExempt ? words.total : words.totalWithVat} last>
              {formatMoney(totals.total, country, locale)}
            </Sum>
          </dl>
        )}

        {payment.length > 0 && <Terms facts={payment} className="document-payment" />}
        {text !== null && <p className="document-text">{text}</p>}
        {notes.map((note) => (
          <p key={note} className="document-note">
            {note}
          </p>
        ))}

        <SellerDetails
          seller={seller}
          language={language}
          country={country}
          extra={lineOfCountry(seller.country)}
        />
      </div>
    </section>
  );
}

function Terms({ facts, className }: { facts: Facts; className: string }) {
  return (
    <dl className={className}>
      {facts.map(
        ([term, value]) =>
          value !== null && (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

function Address({ buyer, country }: { buyer: PrintedBuyer | null; country: string[] }) {
  const lines = buyer === null ? ['–'] : [buyer.name, ...addressLines(buyer), ...country];
  return (
    <address className="document-buyer">
      {lines.map((line, index) => (
        <span key={index}>
          <bdi>{line}</bdi>
        </span>
      ))}
    </address>
  );
}

function Description({ line }: { line: DocumentLine }) {
  return (
    <th role="rowheader" scope="row">
      <span className="document-description">{line.description}</span>
      {line.exemptReason !== null && <span className="document-reason">{line.exemptReason}</span>}
    </th>
  );
}

function Sum({
  term,
  last = false,
  children,
}: {
  term: string;
  last?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={last ? 'sale-totals-sum' : undefined}>
      <dt>{term}</dt>
      <dd className="amount">{children}</dd>
    </div>
  );
}

/** Who sends it, as at the foot of a letter: the address, the company's numbers, and its register. */
function SellerDetails({
  seller,
  language,
  country,
  extra,
}: Pick<Quote, 'seller' | 'language'> & { country: CountryCode; extra: string[] }) {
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
  const written = (all: typeof numbers | typeof details) =>
    all.flatMap(([term, value]) =>
      term === undefined || value === undefined || value === null || value === ''
        ? []
        : [`${term[language]}: ${value}`],
    );
  const columns = [
    [seller.name, ...addressLines(seller), ...extra],
    written(numbers),
    written(details),
  ].filter((column) => column.length > 0);
  return (
    <footer className="document-foot">
      {columns.map((column, place) => (
        <p key={place}>
          {column.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </p>
      ))}
    </footer>
  );
}
