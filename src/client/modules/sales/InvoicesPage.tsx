// The invoice list, at /c/<workspace>/invoices (SPEC-sales §5, §6, §16, T43).
import { useTranslation } from 'react-i18next';
import { shownInvoiceStatuses, type InvoiceListItem } from '../../../shared/sales/invoice.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { DocumentList } from './DocumentList.tsx';
import { InvoiceStatusTag } from './StatusTag.tsx';

export default function InvoicesPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  return (
    <DocumentList
      of="invoices"
      statuses={shownInvoiceStatuses}
      statusName={(status) => t(`invoices.statuses.${status}`)}
      statusTag={({ status }: InvoiceListItem) => <InvoiceStatusTag status={status} />}
      // Once it's paid or cancelled, nobody waits for that day any more.
      until={({ status, dueOn }) =>
        (status === 'open' || status === 'overdue') && dueOn !== null
          ? t('invoices.list.dueDay', { date: formatDay(dueOn, language, 'medium') })
          : null
      }
    />
  );
}
