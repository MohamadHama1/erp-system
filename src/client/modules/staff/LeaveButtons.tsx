// The two ways to be away (SPEC-staff §4, §5): asking for leave, and reporting sick. Which one was
// chosen goes to the form in the history's own state, never in an address (LOG-2).
import { CalendarPlus, Thermometer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { newLeaveHref, type NewLeaveState } from './paths.ts';

export function LeaveButtons() {
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  const to = newLeaveHref(workspace);
  return (
    <div className="leave-buttons">
      <Link to={to} className="button-primary customers-add">
        <CalendarPlus className="button-icon" aria-hidden="true" />
        {t('staff.leave.ask')}
      </Link>
      <Link
        to={to}
        state={{ sick: true } satisfies NewLeaveState}
        className="button-secondary customers-add"
      >
        <Thermometer className="button-icon" aria-hidden="true" />
        {t('staff.leave.reportSick')}
      </Link>
    </div>
  );
}
