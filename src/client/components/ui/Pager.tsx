// Back and forward through a long list, with where the reader is in it. Shared by the lists that
// come a page at a time (customers T32, leave T35).
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';

interface PagerProps {
  page: number;
  /** How many are on this page, and in all. */
  shown: number;
  total: number;
  pageSize: number;
  onTurn: (page: number) => void;
}

export function Pager({ page, shown, total, pageSize, onTurn }: PagerProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  if (total <= pageSize) return null;
  const number = new Intl.NumberFormat(language);
  const before = (page - 1) * pageSize;
  return (
    <nav className="customers-pages" aria-label={t('customers.list.pages')}>
      <button
        type="button"
        className="button-secondary"
        disabled={page <= 1}
        onClick={() => onTurn(page - 1)}
      >
        <ChevronLeft className="button-icon icon-directional" aria-hidden="true" />
        {t('customers.list.previous')}
      </button>
      <p className="log-summary">
        {t('customers.list.range', {
          from: number.format(before + 1),
          to: number.format(before + shown),
          total: number.format(total),
        })}
      </p>
      <button
        type="button"
        className="button-secondary"
        disabled={page * pageSize >= total}
        onClick={() => onTurn(page + 1)}
      >
        {t('customers.list.next')}
        <ChevronRight className="button-icon icon-directional" aria-hidden="true" />
      </button>
    </nav>
  );
}
