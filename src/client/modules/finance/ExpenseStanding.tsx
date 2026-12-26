// What an expense waits for, or why it was turned down (SPEC-finance §4, §5, T50), above its facts:
// someone's approval, the money that has to go back to whoever paid, or that has to come back.
import { useTranslation } from 'react-i18next';
import type { Expense } from '../../../shared/finance/expense.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import { apart, asWritten } from '../../lib/apart.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';

export function ExpenseStanding({ expense }: { expense: Expense }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { status, amount, paidBy, repaidOn, reason, actions } = expense;
  const money = apart(formatMoney(amount, session.workspace.country, language));

  let text: string | undefined;
  if (status === 'waiting') {
    const approves = can(session.role, 'expenses:approve');
    text = approves ? t('expenses.standing.waitingOther') : t('expenses.standing.waiting');
    if (actions.includes('approve')) text = t('expenses.standing.forYou');
  } else if (paidBy.payer === 'person' && status !== 'rejected') {
    const name = paidBy.person === null ? null : asWritten(paidBy.person.name);
    const about = { amount: money, name: name ?? '' };
    if (repaidOn !== null) {
      const paid = { ...about, date: formatDay(repaidOn, language) };
      const which = status === 'cancelled' ? 'comesBack' : 'paidBack';
      text =
        name === null
          ? t(`expenses.standing.${which}Former`, paid)
          : t(`expenses.standing.${which}`, paid);
    } else if (status === 'approved') {
      text =
        name === null
          ? t('expenses.standing.toPayBackFormer', about)
          : t('expenses.standing.toPayBack', about);
    }
  }
  if (text === undefined && reason === null) return null;
  return (
    <div className="expense-standing">
      {reason !== null && (
        <div>
          <p className="field-label">
            {status === 'cancelled' ? t('expenses.cancel.reason') : t('expenses.reject.reason')}
          </p>
          <p className="note-body" dir="auto">
            {reason}
          </p>
        </div>
      )}
      {text !== undefined && <p>{text}</p>}
    </div>
  );
}
