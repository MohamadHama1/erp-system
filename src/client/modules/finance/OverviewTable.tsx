// The overview's table (SPEC-finance §8, T51): every number of the chart. Four columns where there's
// room, and on a phone the month above its three figures. What was spent in a month leads to its
// expenses.
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { monthsOf, type Figures, type Overview } from '../../../shared/finance/overview.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import { monthName } from '../../components/chart/month-name.ts';
import { apart } from '../../lib/apart.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { Money } from '../sales/Money.tsx';
import { everything, expenseQueryOf } from './expense-view.ts';
import { expensesHref } from './paths.ts';

const figures = ['income', 'expenses', 'profit'] as const satisfies (keyof Figures)[];

export function OverviewTable({ overview, country }: { overview: Overview; country: CountryCode }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { workspace = '' } = useParams();
  const { year, thisMonth, months, total } = overview;
  const money = (amount: number) => formatMoney(amount, country, language);
  const labelled = (figure: keyof Figures) => (
    // The columns have no heads on a phone.
    <span className="overview-label" aria-hidden="true">
      {t(`expenses.overview.${figure}`)}
    </span>
  );

  return (
    <table
      className="overview-table"
      aria-label={t('expenses.overview.table', { year: String(year) })}
      role="table"
    >
      <thead role="rowgroup">
        <tr className="overview-row" role="row">
          <th role="columnheader" scope="col">
            {t('expenses.overview.month')}
          </th>
          {figures.map((figure) => (
            <th key={figure} role="columnheader" scope="col" data-figure={figure}>
              {t(`expenses.overview.${figure}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {monthsOf(year).map((month) => {
          const found = months.find((one) => one.month === month);
          const isNow = month === thisMonth;
          return (
            <tr key={month} className="overview-row" role="row" data-later={found === undefined}>
              <th role="rowheader" scope="row">
                {isNow
                  ? t('expenses.overview.soFar', { period: monthName(month, language, 'long') })
                  : monthName(month, language, 'long')}
              </th>
              {figures.map((figure) => (
                <td key={figure} role="cell" data-figure={figure}>
                  {found !== undefined && (
                    <>
                      {labelled(figure)}
                      {figure === 'expenses' && found.expenses !== 0 ? (
                        <Link
                          to={expensesHref(
                            workspace,
                            expenseQueryOf({ ...everything, status: 'approved', month }, true),
                          )}
                          className="overview-link"
                          aria-label={t('expenses.overview.expensesOf', {
                            month: monthName(month, language, 'year'),
                            amount: apart(money(found.expenses)),
                          })}
                        >
                          <Money>{money(found.expenses)}</Money>
                        </Link>
                      ) : (
                        <Money>{money(found[figure])}</Money>
                      )}
                    </>
                  )}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
      <tfoot role="rowgroup">
        <tr className="overview-row" role="row">
          <th role="rowheader" scope="row">
            {t('expenses.overview.total')}
          </th>
          {figures.map((figure) => (
            <td key={figure} role="cell" data-figure={figure}>
              {labelled(figure)}
              <Money>{money(total[figure])}</Money>
            </td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}
