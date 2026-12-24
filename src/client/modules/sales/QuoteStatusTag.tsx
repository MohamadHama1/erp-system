// Where a quote stands (SPEC-sales §3): in words, with an icon, never by colour alone. Sent has the
// colour of what's open (DESIGN.md). Expired has none: that one is amber too in three designs.
import { CircleCheck, CircleX, ClockAlert, PencilLine, Send, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ShownQuoteStatus } from '../../../shared/sales/quote.ts';

const looks: Record<ShownQuoteStatus, { icon: LucideIcon; tone?: string }> = {
  draft: { icon: PencilLine },
  sent: { icon: Send, tone: 'open' },
  expired: { icon: ClockAlert },
  accepted: { icon: CircleCheck, tone: 'success' },
  rejected: { icon: CircleX, tone: 'danger' },
};

export function QuoteStatusTag({ status }: { status: ShownQuoteStatus }) {
  const { t } = useTranslation();
  const { icon: Icon, tone } = looks[status];
  return (
    <span className="member-tag staff-tag" data-tone={tone}>
      <Icon className="staff-tag-icon" aria-hidden="true" />
      {t(`quotes.statuses.${status}`)}
    </span>
  );
}
