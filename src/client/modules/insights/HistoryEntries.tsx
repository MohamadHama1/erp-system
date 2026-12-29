// The entries of a customer's history (SPEC-insights §6, T55): when it was, what it is, where it stands
// now, and the amount. Each leads to its own page, and a note to the customer's notes. What people wrote
// is shown as text, in its own direction (INP-2).
import { Calendar, FileText, FileX, Receipt, StickyNote, type LucideIcon } from 'lucide-react';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { dayOf } from '../../../shared/calendar/period.ts';
import type { HistoryAppointment, HistoryEntry } from '../../../shared/insights/history.ts';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import { apart, asWritten } from '../../lib/apart.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { namesText, timesText, whenText } from '../calendar/calendar-format.ts';
import { partOn } from '../calendar/day-part.ts';
import { appointmentHref } from '../calendar/paths.ts';
import { customerHref } from '../customers/paths.ts';
import { useSession } from '../identity/session.tsx';
import { Money } from '../sales/Money.tsx';
import { documentHref } from '../sales/paths.ts';
import { InvoiceStatusTag, QuoteStatusTag } from '../sales/StatusTag.tsx';

const icons: Record<HistoryEntry['kind'], LucideIcon> = {
  quote: FileText,
  invoice: Receipt,
  cancellation: FileX,
  appointment: Calendar,
  note: StickyNote,
};

/** The times when it was on one day, and both ends when it ran over several. */
function timesOf(appointment: HistoryAppointment, language: string, t: TFunction): string {
  return partOn(dayOf(appointment.from), appointment).kind === 'times'
    ? timesText(appointment)
    : whenText(appointment, language, t);
}

interface Shown {
  /** Its day, and with the time where it has one. */
  readonly when: string;
  readonly to: string;
  readonly title: ReactNode;
  readonly about?: ReactNode;
  readonly total?: number;
}

export function HistoryEntries({
  workspace,
  customerId,
  entries,
}: {
  workspace: string;
  customerId: string;
  entries: readonly HistoryEntry[];
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();

  function shown(entry: HistoryEntry): Shown {
    switch (entry.kind) {
      case 'appointment': {
        const people = entry.people.toSorted(new Intl.Collator(language).compare);
        return {
          when: entry.from,
          to: appointmentHref(workspace, entry.id),
          title: <bdi>{entry.title}</bdi>,
          about: (
            <p className="customers-sub history-about">
              <span>{timesOf(entry, language, t)}</span>
              {people.length > 0 && <span>{namesText(people, language)}</span>}
            </p>
          ),
        };
      }
      case 'note':
        return {
          when: entry.at,
          to: customerHref(workspace, customerId),
          title:
            entry.author === null
              ? t('insights.history.noteFormer')
              : t('insights.history.noteBy', { name: asWritten(entry.author) }),
          about: <p className="history-note">{entry.text}</p>,
        };
      case 'quote':
        return {
          when: entry.day,
          to: documentHref('quotes', workspace, entry.id),
          title: t('insights.history.quote', { number: apart(entry.number) }),
          about: (
            <p className="dashboard-tags">
              <QuoteStatusTag status={entry.status} />
            </p>
          ),
          total: entry.total,
        };
      case 'invoice':
        return {
          when: entry.day,
          to: documentHref('invoices', workspace, entry.id),
          title: t('insights.history.invoice', { number: apart(entry.number) }),
          about: (
            <p className="dashboard-tags">
              <InvoiceStatusTag status={entry.status} />
              {entry.paidOn !== null && (
                <time dateTime={entry.paidOn} className="customers-sub">
                  {formatDay(entry.paidOn, language, 'medium')}
                </time>
              )}
            </p>
          ),
          total: entry.total,
        };
      case 'cancellation':
        return {
          when: entry.day,
          to: documentHref('invoices', workspace, entry.id),
          title: t('insights.history.cancellation', { number: apart(entry.number) }),
          about: (
            <p className="dashboard-tags">
              {/* That it's a cancellation is what the title says. */}
              {entry.status === 'to-repay' && <InvoiceStatusTag status={entry.status} />}
              {entry.cancels !== null && (
                <span className="customers-sub">
                  {t('insights.history.cancels', { number: apart(entry.cancels) })}
                </span>
              )}
            </p>
          ),
          total: entry.total,
        };
    }
  }

  if (entries.length === 0) return null;
  return (
    <ol className="history-list">
      {entries.map((entry) => {
        const Icon = icons[entry.kind];
        const { when, to, title, about, total } = shown(entry);
        return (
          <li key={entry.id} data-entry={entry.id} tabIndex={-1} className="history-entry">
            <time dateTime={when} className="history-day">
              {formatDay(dayOf(when), language, 'medium')}
            </time>
            <Icon className="dashboard-icon history-icon" aria-hidden="true" />
            <div className="history-what">
              <Link to={to} className="customers-link">
                {title}
              </Link>
              {about}
            </div>
            {total !== undefined && (
              <span className="history-total">
                <Money>{formatMoney(total, session.workspace.country, language)}</Money>
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
