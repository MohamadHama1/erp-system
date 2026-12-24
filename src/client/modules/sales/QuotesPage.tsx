// The quote list, at /c/<workspace>/quotes (SPEC-sales §3, §16, T42).
import { useTranslation } from 'react-i18next';
import { shownQuoteStatuses, type QuoteListItem } from '../../../shared/sales/quote.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { DocumentList } from './DocumentList.tsx';
import { QuoteStatusTag } from './StatusTag.tsx';

export default function QuotesPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  return (
    <DocumentList
      of="quotes"
      statuses={shownQuoteStatuses}
      statusName={(status) => t(`quotes.statuses.${status}`)}
      statusTag={({ status }: QuoteListItem) => <QuoteStatusTag status={status} />}
      until={({ validUntil }) =>
        validUntil &&
        t('quotes.list.validUntilDay', { date: formatDay(validUntil, language, 'medium') })
      }
    />
  );
}
