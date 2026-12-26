// Where an expense stands (SPEC-finance §4, §5, §7, T50): in words, with an icon, never by colour alone.
// Money that still has to go back to someone shows as what's open, as an unpaid invoice does.
import {
  CircleCheck,
  CircleX,
  FileX,
  HandCoins,
  Hourglass,
  ReceiptText,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ExpenseListItem, ExpenseStatus } from '../../../shared/finance/expense.ts';

interface TagProps {
  icon: LucideIcon;
  tone?: 'open' | 'success' | 'danger' | 'warning';
  children: string;
}

function Tag({ icon: Icon, tone, children }: TagProps) {
  return (
    <span className="member-tag staff-tag" data-tone={tone}>
      <Icon className="staff-tag-icon" aria-hidden="true" />
      {children}
    </span>
  );
}

const looks: Record<ExpenseStatus, Omit<TagProps, 'children'>> = {
  waiting: { icon: Hourglass, tone: 'open' },
  approved: { icon: CircleCheck, tone: 'success' },
  rejected: { icon: CircleX, tone: 'danger' },
  cancelled: { icon: FileX },
};

/** Its status, what's still owed for it, and whether its receipt is missing. */
export function ExpenseTags({
  expense: { status, paidBy, repaidOn, hasReceipt },
}: {
  expense: Pick<ExpenseListItem, 'status' | 'paidBy' | 'repaidOn' | 'hasReceipt'>;
}) {
  const { t } = useTranslation();
  const isOwed = status === 'approved' && paidBy.payer === 'person' && repaidOn === null;
  return (
    <span className="expense-tags">
      <Tag {...looks[status]}>{t(`expenses.statuses.${status}`)}</Tag>
      {isOwed && (
        <Tag icon={HandCoins} tone="open">
          {t('expenses.statuses.to-pay-back')}
        </Tag>
      )}
      {repaidOn !== null && <Tag icon={Undo2}>{t('expenses.paidBack')}</Tag>}
      {!hasReceipt && (
        <Tag icon={ReceiptText} tone="warning">
          {t('expenses.noReceipt')}
        </Tag>
      )}
    </span>
  );
}
