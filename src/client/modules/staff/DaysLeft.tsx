// What a vacation leaves in each leave year it takes days from (SPEC-staff §4, T36): on the form while
// the days are chosen, and on a request for whoever decides it. Going below zero is said, not refused.
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { YearAfter } from '../../../shared/staff/balance.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { yearText } from './balance-view.ts';
import { daysText } from './draft.ts';

export function DaysLeft({ years }: { years: readonly YearAfter[] }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  return years.map(({ year, left, waiting }) => (
    <div key={year.start} className="leave-left">
      <p>
        {t('staff.balance.after', {
          year: yearText(year, language),
          total: daysText(left, language),
        })}
      </p>
      {left < 0 && (
        <p className="leave-over">
          <TriangleAlert className="leave-over-icon" aria-hidden="true" />
          {t('staff.balance.tooMany', { total: daysText(-left, language) })}
        </p>
      )}
      {waiting > 0 && (
        <p>{t('staff.balance.alsoWaiting', { total: daysText(waiting, language) })}</p>
      )}
    </div>
  ));
}
