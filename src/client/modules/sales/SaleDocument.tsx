// A quote or an invoice as the customer sees it (SPEC-sales §3, §5, §8, §16, T42, T43): in the
// document's own language, left to right whatever the page is in. A draft shows what it would print
// now, and one that's gone out its own copy. What it says comes from the same code as the PDF's
// (shared/sales/printout.ts), so the two can't differ.
import { useTranslation } from 'react-i18next';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import type { Invoice } from '../../../shared/sales/invoice.ts';
import {
  invoicePrintout,
  quotePrintout,
  type Fact,
  type Printout,
} from '../../../shared/sales/printout.ts';
import type { Quote } from '../../../shared/sales/quote.ts';

export function QuoteDocument({ quote, country }: { quote: Quote; country: CountryCode }) {
  const { t } = useTranslation();
  return <SaleDocument label={t('quotes.detail.document')} of={quotePrintout(quote, country)} />;
}

export function InvoiceDocument({ invoice, country }: { invoice: Invoice; country: CountryCode }) {
  const { t } = useTranslation();
  return (
    <SaleDocument
      label={
        invoice.cancels === null ? t('invoices.detail.document') : t('invoices.detail.cancellation')
      }
      of={invoicePrintout(invoice, country)}
    />
  );
}

interface SaleDocumentProps {
  /** What the page calls it, in the reader's language. */
  label: string;
  of: Printout;
}

function SaleDocument({
  label,
  of: { language, title, seller, buyer, facts, heads, lines, sums, payment, text, notes, foot },
}: SaleDocumentProps) {
  return (
    <section className="card sale-document" aria-label={label}>
      <div lang={language} dir="ltr">
        <header className="document-top">
          <p className="document-seller">{seller}</p>
          <p className="document-title">{title}</p>
        </header>

        <div className="document-parties">
          <address className="document-buyer">
            {buyer.map((line, index) => (
              <span key={index}>
                <bdi>{line}</bdi>
              </span>
            ))}
          </address>
          <Terms facts={facts} className="document-facts" />
        </div>

        <table className="document-lines" role="table">
          <thead role="rowgroup">
            <tr role="row">
              {heads.map((head) => (
                <th key={head} role="columnheader" scope="col">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {lines.map(({ description, reason, quantity, unitPrice, rate, net }, index) => (
              // The lines of a document that's shown never move, so their place names them.
              <tr key={index} role="row">
                <th role="rowheader" scope="row">
                  <span className="document-description">{description}</span>
                  {reason !== null && <span className="document-reason">{reason}</span>}
                </th>
                <td role="cell">{quantity}</td>
                <td role="cell" className="document-price">
                  {unitPrice}
                </td>
                {rate !== null && <td role="cell">{rate}</td>}
                <td role="cell" className="document-net">
                  {net}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {sums.length > 0 && (
          <dl className="sale-totals document-totals">
            {sums.map(([term, sum], index) => (
              <div key={term} className={index === sums.length - 1 ? 'sale-totals-sum' : undefined}>
                <dt>{term}</dt>
                <dd className="amount">{sum}</dd>
              </div>
            ))}
          </dl>
        )}

        {payment.length > 0 && <Terms facts={payment} className="document-payment" />}
        {text !== null && <p className="document-text">{text}</p>}
        {notes.map((note) => (
          <p key={note} className="document-note">
            {note}
          </p>
        ))}

        <footer className="document-foot">
          {foot.map((column, place) => (
            <p key={place}>
              {column.map((line, index) => (
                <span key={index}>{line}</span>
              ))}
            </p>
          ))}
        </footer>
      </div>
    </section>
  );
}

function Terms({ facts, className }: { facts: readonly Fact[]; className: string }) {
  return (
    <dl className={className}>
      {facts.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
