// What became of an issued invoice (SPEC-sales §6, §16, T45): the day it was paid, the invoice that
// cancelled it or the one it cancels, and what still has to go back to the customer. None of it is on
// the document itself, so the page says it above.
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import type { Invoice } from '../../../shared/sales/invoice.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { apart } from '../../lib/apart.ts';
import { documentHref, type DocumentState } from './paths.ts';

export function InvoiceStanding({
  invoice: { status, cancels, cancelledBy, paidOn, paymentDays, totals },
  workspace,
  opened,
}: {
  invoice: Invoice;
  workspace: string;
  /** The list this was opened from, which the other one goes back to as well. */
  opened: DocumentState;
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  if (cancels === null && cancelledBy === null && paidOn === null) return null;
  // The first day a repayment can have is the day the customer paid.
  const wasPaidOn = status === 'to-repay' ? paymentDays?.from : undefined;
  const link = (id: string | null, number: string | null) =>
    id === null ? (
      <bdi dir="ltr">{number}</bdi>
    ) : (
      <Link className="text-link" to={documentHref('invoices', workspace, id)} state={opened}>
        <bdi dir="ltr">{number}</bdi>
      </Link>
    );
  return (
    <div className="invoice-standing">
      {cancels !== null && (
        <p>
          {t('invoices.detail.cancels')} {link(cancels.id, cancels.number)}
        </p>
      )}
      {cancelledBy !== null && (
        <p>
          {t('invoices.detail.cancelledBy')} {link(cancelledBy.id, cancelledBy.number)}
        </p>
      )}
      {wasPaidOn !== undefined && (
        <p>
          {t('invoices.detail.toRepay', {
            date: formatDay(wasPaidOn, language),
            amount: apart(
              formatMoney(0 - (totals?.total ?? 0), session.workspace.country, language),
            ),
          })}
        </p>
      )}
      {paidOn !== null && (
        <p>
          {cancels === null
            ? t('invoices.detail.paidOn', { date: formatDay(paidOn, language) })
            : t('invoices.detail.repaidOn', { date: formatDay(paidOn, language) })}
        </p>
      )}
    </div>
  );
}
