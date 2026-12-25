// Where a quote or an invoice stands (SPEC-sales §3, §6): in words, with an icon, never by colour
// alone. What's waiting for an answer or a payment has the colour of what's open (DESIGN.md). An
// expired quote has none, since that one is amber too in three designs. An overdue invoice is red:
// it's money that should have come. So is what has to be repaid: it's money that should have gone.
import {
  CircleCheck,
  CircleX,
  ClockAlert,
  FileX,
  Hourglass,
  PencilLine,
  Send,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ShownInvoiceStatus } from '../../../shared/sales/invoice.ts';
import type { ShownQuoteStatus } from '../../../shared/sales/quote.ts';

interface Look {
  icon: LucideIcon;
  tone?: 'open' | 'success' | 'danger';
}

const quoteLooks: Record<ShownQuoteStatus, Look> = {
  draft: { icon: PencilLine },
  sent: { icon: Send, tone: 'open' },
  expired: { icon: ClockAlert },
  accepted: { icon: CircleCheck, tone: 'success' },
  rejected: { icon: CircleX, tone: 'danger' },
};

const invoiceLooks: Record<ShownInvoiceStatus, Look> = {
  draft: { icon: PencilLine },
  open: { icon: Hourglass, tone: 'open' },
  overdue: { icon: ClockAlert, tone: 'danger' },
  paid: { icon: CircleCheck, tone: 'success' },
  cancelled: { icon: CircleX },
  'to-repay': { icon: Undo2, tone: 'danger' },
  cancellation: { icon: FileX },
};

function Tag({ look: { icon: Icon, tone }, children }: { look: Look; children: string }) {
  return (
    <span className="member-tag staff-tag" data-tone={tone}>
      <Icon className="staff-tag-icon" aria-hidden="true" />
      {children}
    </span>
  );
}

export function QuoteStatusTag({ status }: { status: ShownQuoteStatus }) {
  const { t } = useTranslation();
  return <Tag look={quoteLooks[status]}>{t(`quotes.statuses.${status}`)}</Tag>;
}

export function InvoiceStatusTag({ status }: { status: ShownInvoiceStatus }) {
  const { t } = useTranslation();
  return <Tag look={invoiceLooks[status]}>{t(`invoices.statuses.${status}`)}</Tag>;
}
