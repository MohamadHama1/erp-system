// The three parts of the reports (SPEC-insights §5, T54). Each says what kind of amount it has, and a
// part without anything in it says so in words. The charts are our own SVG and thin bars, and the
// numbers always stand beside or under them.
import { Fragment, useCallback, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { shareOf, type Reports } from '../../../shared/insights/reports.ts';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import { MonthChart } from '../../components/chart/MonthChart.tsx';
import { monthName } from '../../components/chart/month-name.ts';
import type { ChartRoom } from '../../components/chart/month-plan.ts';
import { apart } from '../../lib/apart.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { customerHistoryHref } from '../customers/paths.ts';
import { overviewHref } from '../finance/paths.ts';
import { useSession } from '../identity/session.tsx';
import { Money } from '../sales/Money.tsx';
import { documentsHref } from '../sales/paths.ts';
import { lengthOf, planIncome } from './income-chart.ts';

interface PartProps {
  workspace: string;
  reports: Reports;
}

function Report({ title, basis, children }: { title: string; basis: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="card report" aria-labelledby={id}>
      <div>
        <h2 id={id} className="members-card-title">
          {title}
        </h2>
        <p className="members-card-intro">{basis}</p>
      </div>
      {children}
    </section>
  );
}

/** How amounts, shares and numbers are written for this company and reader. */
function useWriting() {
  const { language } = usePreferences();
  const { session } = useSession();
  const { country } = session.workspace;
  return {
    language,
    country,
    money: (amount: number) => formatMoney(amount, country, language),
    number: (amount: number) => new Intl.NumberFormat(language).format(amount),
    share: (part: number | null) =>
      part === null
        ? '–'
        : new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 }).format(
            part,
          ),
  };
}

export function IncomeByMonth({
  workspace,
  reports: {
    thisMonth,
    income: { months, total },
  },
}: PartProps) {
  const { t } = useTranslation();
  const { language, country, money } = useWriting();
  const [pointed, setPointed] = useState<string | null>(null);
  const plan = useCallback((room: ChartRoom) => planIncome(months, room), [months]);

  const nameOf = (month: string) => {
    const name = monthName(month, language, 'year');
    return month === thisMonth ? t('expenses.overview.soFar', { period: name }) : name;
  };
  const span = {
    from: monthName(months[0]?.month ?? thisMonth, language, 'year'),
    to: monthName(thisMonth, language, 'year'),
  };
  const shown = months.find(({ month }) => month === pointed);

  return (
    <Report title={t('insights.reports.income.title')} basis={t('insights.reports.income.basis')}>
      {months.every(({ income }) => income === 0) ? (
        <p>{t('insights.reports.income.none')}</p>
      ) : (
        <>
          <dl className="report-figure">
            <dt>
              {shown === undefined ? t('insights.reports.income.period') : nameOf(shown.month)}
            </dt>
            <dd>
              <Money>{money(shown?.income ?? total)}</Money>
            </dd>
          </dl>
          <MonthChart
            plan={plan}
            country={country}
            thisMonth={thisMonth}
            label={t('insights.reports.income.chart', { ...span, total: apart(money(total)) })}
            pointed={pointed}
            onPoint={setPointed}
          >
            {({ months: planned }) =>
              planned.map(({ month, bar }) =>
                bar === null ? null : <path key={month} className="chart-income" d={bar} />,
              )
            }
          </MonthChart>
          <table
            className="report-months"
            aria-label={t('insights.reports.income.table', span)}
            role="table"
          >
            <thead role="rowgroup" className="visually-hidden">
              <tr role="row">
                <th role="columnheader" scope="col">
                  {t('expenses.overview.month')}
                </th>
                <th role="columnheader" scope="col">
                  {t('expenses.overview.income')}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {months.map(({ month, income }) => (
                <tr key={month} role="row">
                  <th role="rowheader" scope="row">
                    {nameOf(month)}
                  </th>
                  <td role="cell">
                    <Money>{money(income)}</Money>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot role="rowgroup">
              <tr role="row">
                <th role="rowheader" scope="row">
                  {t('expenses.overview.total')}
                </th>
                <td role="cell">
                  <Money>{money(total)}</Money>
                </td>
              </tr>
            </tfoot>
          </table>
        </>
      )}
      <Link to={overviewHref(workspace)} className="dashboard-more">
        {t('insights.dashboard.figures.overview')}
      </Link>
    </Report>
  );
}

interface BarRow {
  key: string;
  name: ReactNode;
  amount: number;
  /** The last column: a share, or how many. */
  last: string;
  /** From 0 to 100. Only what is compared has a bar. */
  length?: number;
}

/** Amounts with a thin bar each. The bar says nothing that the numbers don't. */
function BarTable({
  of,
  label,
  heads,
  rows,
  total,
}: {
  of: 'income' | 'open';
  label: string;
  heads: readonly [string, string, string];
  rows: readonly BarRow[];
  total: Pick<BarRow, 'amount' | 'last'>;
}) {
  const { t } = useTranslation();
  const { money } = useWriting();
  const cells = ({ name, amount, last, length }: Omit<BarRow, 'key'>) => (
    <tr role="row">
      <th role="rowheader" scope="row" data-alone={length === undefined}>
        {name}
      </th>
      {length !== undefined && (
        <td className="report-bar" aria-hidden="true">
          {length > 0 && <span style={{ '--length': length } as CSSProperties} />}
        </td>
      )}
      <td role="cell">
        <Money>{money(amount)}</Money>
      </td>
      <td role="cell">
        <Money>{last}</Money>
      </td>
    </tr>
  );
  return (
    <table className="report-table" data-of={of} aria-label={label} role="table">
      <thead role="rowgroup">
        <tr role="row">
          {heads.map((head) => (
            <th key={head} role="columnheader" scope="col">
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map(({ key, ...row }) => (
          <Fragment key={key}>{cells(row)}</Fragment>
        ))}
      </tbody>
      <tfoot role="rowgroup">{cells({ name: t('expenses.overview.total'), ...total })}</tfoot>
    </table>
  );
}

export function IncomeByCustomer({
  workspace,
  reports: {
    thisMonth,
    customers: { top, other, deleted, total },
  },
}: PartProps) {
  const { t } = useTranslation();
  const { share } = useWriting();
  const title = t('insights.reports.customers.title', { year: thisMonth.slice(0, 4) });
  const largest = top[0]?.income ?? 0;
  const rows: BarRow[] = top.map(({ id, name, income, share: part }) => ({
    key: id,
    name: (
      <Link to={customerHistoryHref(workspace, id)} className="customers-link">
        <bdi>{name}</bdi>
      </Link>
    ),
    amount: income,
    last: share(part),
    length: lengthOf(income, largest),
  }));
  for (const [key, rest] of [
    ['other', other],
    ['deleted', deleted],
  ] as const) {
    if (rest === null) continue;
    const name = t(`insights.reports.customers.${key}`);
    rows.push({ key, name, amount: rest.income, last: share(rest.share) });
  }
  return (
    <Report title={title} basis={t('insights.reports.customers.basis')}>
      {rows.length === 0 ? (
        <p>{t('insights.reports.customers.none')}</p>
      ) : (
        <BarTable
          of="income"
          label={title}
          heads={[
            t('insights.reports.customers.customer'),
            t('expenses.overview.income'),
            t('insights.reports.customers.share'),
          ]}
          rows={rows}
          total={{ amount: total, last: share(shareOf(total, total)) }}
        />
      )}
    </Report>
  );
}

export function OpenByAge({
  workspace,
  reports: {
    openInvoices: { groups, total },
  },
}: PartProps) {
  const { t } = useTranslation();
  const { number } = useWriting();
  const title = t('insights.reports.age.title');
  const invoices = documentsHref('invoices', workspace);
  const notDue = groups.find(({ group }) => group === 'notDue')?.count ?? 0;
  const largest = Math.max(...groups.map(({ amount }) => amount));
  return (
    <Report title={title} basis={t('insights.reports.age.basis')}>
      {total.count === 0 ? (
        <>
          <p>{t('insights.dashboard.figures.noneOpen')}</p>
          <Link to={invoices} className="dashboard-more">
            {t('insights.dashboard.figures.invoices')}
          </Link>
        </>
      ) : (
        <>
          <BarTable
            of="open"
            label={title}
            heads={[
              t('insights.reports.age.age'),
              t('insights.reports.age.amount'),
              t('insights.reports.age.invoices'),
            ]}
            rows={groups.map(({ group, count, amount }) => ({
              key: group,
              name: t(`insights.reports.age.${group}`),
              amount,
              last: number(count),
              length: lengthOf(amount, largest),
            }))}
            total={{ amount: total.amount, last: number(total.count) }}
          />
          {/* One list has everything that's late, so there's one link to it, with its number. */}
          <p className="report-links">
            {notDue > 0 && (
              <Link to={`${invoices}?status=open`} className="dashboard-more">
                {t('insights.dashboard.figures.notDue', { total: number(notDue) })}
              </Link>
            )}
            {total.count > notDue && (
              <Link to={`${invoices}?status=overdue`} className="dashboard-more">
                {t('insights.dashboard.figures.overdue', { total: number(total.count - notDue) })}
              </Link>
            )}
          </p>
        </>
      )}
    </Report>
  );
}
