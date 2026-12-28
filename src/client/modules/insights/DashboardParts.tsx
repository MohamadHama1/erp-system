// The parts of the dashboard (SPEC-insights §4, T53). Everything leads somewhere: a task and an
// appointment to their page, a number to the list behind it, with the same filter.
import { CalendarX, CircleCheck, Receipt, Wallet, type LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Dashboard, OpenAmount } from '../../../shared/insights/dashboard.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { dayText, namesText, partText } from '../calendar/calendar-format.ts';
import { byName, partOn } from '../calendar/day-part.ts';
import { appointmentHref, calendarHref } from '../calendar/paths.ts';
import { expensesHref, overviewHref } from '../finance/paths.ts';
import { useSession } from '../identity/session.tsx';
import { Money } from '../sales/Money.tsx';
import { documentsHref } from '../sales/paths.ts';
import { leaveHref } from '../staff/paths.ts';
import { taskHref, tasksHref } from '../tasks/paths.ts';
import { DueTag, PriorityTag } from '../tasks/TaskTags.tsx';

function Part({
  of,
  title,
  sub,
  children,
}: {
  of: string;
  title: string;
  sub?: string | undefined;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={`card dashboard-part dashboard-${of}`} aria-labelledby={id}>
      <div>
        <h2 id={id} className="members-card-title">
          {title}
        </h2>
        {sub !== undefined && <p className="members-card-intro">{sub}</p>}
      </div>
      {children}
    </section>
  );
}

const useNumber = () => {
  const { language } = usePreferences();
  return (amount: number) => new Intl.NumberFormat(language).format(amount);
};

function Amount({ amount }: { amount: number }) {
  const { language } = usePreferences();
  const { session } = useSession();
  return <Money>{formatMoney(amount, session.workspace.country, language)}</Money>;
}

/** What this person can act on, and nothing that isn't there. */
export function Waiting({
  workspace,
  waiting: { overdue, leave, expenses },
}: {
  workspace: string;
  waiting: NonNullable<Dashboard['waiting']>;
}) {
  const { t } = useTranslation();
  const number = useNumber();
  const rows: {
    of: 'overdue' | 'leave' | 'expenses';
    icon: LucideIcon;
    to: string;
    total: number;
  }[] = [
    {
      of: 'overdue' as const,
      icon: Receipt,
      to: `${documentsHref('invoices', workspace)}?status=overdue`,
      total: overdue.count,
    },
    {
      of: 'leave' as const,
      icon: CalendarX,
      to: `${leaveHref(workspace)}?status=pending`,
      total: leave,
    },
    {
      of: 'expenses' as const,
      icon: Wallet,
      to: expensesHref(workspace, '?status=waiting'),
      total: expenses,
    },
  ].filter(({ total }) => total > 0);
  return (
    <Part of="waiting" title={t('insights.dashboard.waiting.title')}>
      {rows.length === 0 ? (
        <p className="dashboard-none">
          <CircleCheck className="button-icon" aria-hidden="true" />
          {t('insights.dashboard.waiting.none')}
        </p>
      ) : (
        <ul className="dashboard-waits">
          {rows.map(({ of, icon: Icon, to, total }) => (
            <li key={of} className="dashboard-row">
              <Icon className="dashboard-icon" aria-hidden="true" />
              <div>
                <Link to={to} className="customers-link">
                  {t(`insights.dashboard.waiting.${of}`, { total: number(total) })}
                </Link>
                {of === 'overdue' && (
                  <p className="customers-sub">
                    <Amount amount={overdue.amount} /> {t('insights.dashboard.withVat')}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}

export function MyTasks({
  workspace,
  tasks: { total, items },
}: {
  workspace: string;
  tasks: Dashboard['tasks'];
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const number = useNumber();
  return (
    <Part
      of="tasks"
      title={t('insights.dashboard.tasks.title')}
      sub={total === 0 ? undefined : t('insights.dashboard.tasks.total', { total: number(total) })}
    >
      {total === 0 ? (
        <p>{t('insights.dashboard.tasks.none')}</p>
      ) : (
        <ul className="dashboard-list">
          {items.map(({ id, title, dueOn, due, priority, project }) => (
            <li key={id} className="dashboard-row">
              <div>
                <Link to={taskHref(workspace, id)} className="customers-link">
                  <bdi>{title}</bdi>
                </Link>
                {project !== null && (
                  <p className="customers-sub">
                    <bdi>{project}</bdi>
                  </p>
                )}
                <p className="dashboard-tags">
                  <DueTag due={due} />
                  {due === 'overdue' && (
                    <span className="customers-sub">{formatDay(dueOn, language, 'medium')}</span>
                  )}
                  {(priority === 'high' || priority === 'urgent') && (
                    <PriorityTag priority={priority} />
                  )}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Link to={tasksHref(workspace)} className="dashboard-more">
        {t('insights.dashboard.tasks.all')}
      </Link>
    </Part>
  );
}

export function Today({
  workspace,
  today,
  appointments: { total, left, items },
}: {
  workspace: string;
  today: IsoDate;
  appointments: Dashboard['appointments'];
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const number = useNumber();
  return (
    <Part
      of="today"
      title={t('insights.dashboard.today.title', { day: dayText(today, language) })}
      sub={
        total === 0
          ? undefined
          : t('insights.dashboard.today.total', { total: number(total), left: number(left) })
      }
    >
      {items.length === 0 ? (
        <p>{t(`insights.dashboard.today.${total === 0 ? 'none' : 'over'}`)}</p>
      ) : (
        <ul className="dashboard-list">
          {items.map(({ id, title, place, people, ...period }) => (
            <li key={id} className="dashboard-row dashboard-appointment">
              <p className="agenda-time">{partText(partOn(today, period), period, t)}</p>
              <div>
                <Link to={appointmentHref(workspace, id)} className="customers-link">
                  <bdi>{title}</bdi>
                </Link>
                {people !== undefined && people.length > 0 && (
                  <p className="customers-sub">
                    {namesText(
                      byName(
                        people.map((name) => ({ name })),
                        language,
                      ).map(({ name }) => name),
                      language,
                    )}
                  </p>
                )}
                {place !== null && (
                  <p className="customers-sub">
                    <bdi>{place}</bdi>
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Link to={calendarHref(workspace)} className="dashboard-more">
        {t('insights.dashboard.today.calendar')}
      </Link>
    </Part>
  );
}

/** The two figures, each with the kind of amount it is and where it comes from (§3). */
export function Figures({
  workspace,
  income,
  open,
  overdue,
}: {
  workspace: string;
  income: number;
  open: OpenAmount;
  overdue: OpenAmount;
}) {
  const { t } = useTranslation();
  const number = useNumber();
  const invoices = (status: 'open' | 'overdue') =>
    `${documentsHref('invoices', workspace)}?status=${status}`;
  return (
    <Part of="figures" title={t('insights.dashboard.figures.title')}>
      <dl className="dashboard-amounts">
        <div>
          <dt>{t('insights.dashboard.figures.income')}</dt>
          <dd className="dashboard-amount">
            <Amount amount={income} />
          </dd>
          <dd className="customers-sub">{t('insights.dashboard.figures.soFar')}</dd>
          <dd>
            <Link to={overviewHref(workspace)} className="dashboard-more">
              {t('insights.dashboard.figures.overview')}
            </Link>
          </dd>
        </div>
        <div>
          <dt>{t('insights.dashboard.figures.open', { total: number(open.count) })}</dt>
          {open.count === 0 ? (
            <>
              <dd className="customers-sub">{t('insights.dashboard.figures.noneOpen')}</dd>
              <dd>
                <Link to={documentsHref('invoices', workspace)} className="dashboard-more">
                  {t('insights.dashboard.figures.invoices')}
                </Link>
              </dd>
            </>
          ) : (
            <>
              <dd className="dashboard-amount">
                <Amount amount={open.amount} />
              </dd>
              <dd className="customers-sub">{t('insights.dashboard.withVat')}</dd>
            </>
          )}
          {open.count > overdue.count && (
            <dd>
              <Link to={invoices('open')} className="dashboard-more">
                {t('insights.dashboard.figures.notDue', {
                  total: number(open.count - overdue.count),
                })}
              </Link>
            </dd>
          )}
          {overdue.count > 0 && (
            <dd>
              <Link to={invoices('overdue')} className="dashboard-more">
                {t('insights.dashboard.figures.overdue', { total: number(overdue.count) })}
              </Link>
            </dd>
          )}
        </div>
      </dl>
    </Part>
  );
}
