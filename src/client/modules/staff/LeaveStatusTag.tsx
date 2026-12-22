// Where a leave stands (SPEC-staff §13): in words, with an icon, never by colour alone. Sick leave
// that stands is recorded, not approved: nobody decides about an illness (§5.2).
import { Ban, Check, Hourglass, X, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LeaveItem, LeaveStatus } from '../../../shared/staff/leave.ts';

const looks: Record<LeaveStatus, { icon: LucideIcon; tone?: 'warning' | 'success' | 'danger' }> = {
  pending: { icon: Hourglass, tone: 'warning' },
  approved: { icon: Check, tone: 'success' },
  rejected: { icon: X, tone: 'danger' },
  cancelled: { icon: Ban },
};

export function LeaveStatusTag({ leave }: { leave: Pick<LeaveItem, 'type' | 'status'> }) {
  const { t } = useTranslation();
  const { type, status } = leave;
  const { icon: Icon, tone } = looks[status];
  const said = type === 'sick' && status === 'approved' ? 'recorded' : status;
  return (
    <span className="member-tag staff-tag" data-tone={tone}>
      <Icon className="staff-tag-icon" aria-hidden="true" />
      {t(`staff.leave.statuses.${said}`)}
    </span>
  );
}
