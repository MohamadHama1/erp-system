// The two halves of Expenses for Owners and Managers (SPEC-finance §14, T51): the expenses themselves,
// and the monthly overview. An Employee has only their own expenses, so no tabs.
import { useTranslation } from 'react-i18next';
import { NavLink, useParams } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import { useSession } from '../identity/session.tsx';
import { expensesHref, overviewHref } from './paths.ts';

export function ExpenseTabs() {
  const { t } = useTranslation();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  if (!can(session.role, 'finance:read')) return null;
  return (
    <nav className="staff-tabs" aria-label={t('expenses.overview.tabs')}>
      <NavLink to={expensesHref(workspace)} end className="staff-tab">
        {t('platform.modules.expenses.title')}
      </NavLink>
      <NavLink to={overviewHref(workspace)} end className="staff-tab">
        {t('expenses.overview.tab')}
      </NavLink>
    </nav>
  );
}
