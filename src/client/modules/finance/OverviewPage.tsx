// The monthly overview (SPEC-finance §8, §14, T51), at /c/<workspace>/expenses/overview, for Owners and
// Managers: what the company earned and spent in each month of a year, as a chart and as a table with
// the same numbers, and what isn't in them. The year is in the address when it isn't this one.
import { ChartNoAxesCombined } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { dayIn } from '../../../shared/days.ts';
import { overviewQuery, type Overview } from '../../../shared/finance/overview.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import { monthName } from '../../components/chart/month-name.ts';
import { SelectField } from '../../components/ui/fields.tsx';
import { useLoaded } from '../../components/useLoaded.tsx';
import { apart } from '../../lib/apart.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { Money } from '../sales/Money.tsx';
import { ExpenseTabs } from './ExpenseTabs.tsx';
import { FigureKey, OverviewChart } from './OverviewChart.tsx';
import { OverviewTable } from './OverviewTable.tsx';
import { expensesHref } from './paths.ts';

export default function OverviewPage() {
  const { session } = useSession();
  const { workspace = '' } = useParams();
  if (!can(session.role, 'finance:read')) return <Navigate to={expensesHref(workspace)} replace />;
  return <CompanyOverview />;
}

function CompanyOverview() {
  const { t } = useTranslation();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const id = useId();
  const { country } = session.workspace;

  const asked = overviewQuery.shape.year.safeParse(params.get('year') ?? undefined).data;
  const { load, data, retry } = useLoaded<Overview>(
    `/api/c/${encodeURIComponent(workspace)}/finance/overview` +
      (asked === undefined ? '' : `?year=${asked}`),
    { keep: true },
  );

  const title = t('expenses.overview.tab');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  const thisYear = Number(dayIn(getJurisdiction(country).timeZone, new Date()).slice(0, 4));
  const year = asked ?? thisYear;
  // The address can ask for a year without figures.
  const years = [...new Set([year, ...(data?.years ?? [thisYear])])].sort((a, b) => b - a);

  function results(): ReactNode {
    if (load === 'failed' || load === 'gone') {
      return (
        <div className="card customers-none">
          <p className="members-intro">{t('expenses.overview.failed')}</p>
          <button type="button" className="button-secondary" onClick={retry}>
            {t('identity.twoFactor.retry')}
          </button>
        </div>
      );
    }
    if (data === undefined) {
      return (
        <p className="page-loading" role="status">
          {t('expenses.overview.loading')}
        </p>
      );
    }
    const isEmpty = data.months.every(({ income, expenses }) => income === 0 && expenses === 0);
    return (
      <>
        {isEmpty ? (
          <div className="card customers-none">
            <ChartNoAxesCombined className="customers-none-icon" aria-hidden="true" />
            <h2 className="members-card-title">
              {t('expenses.overview.emptyTitle', { year: String(data.year) })}
            </h2>
            <p className="members-card-intro">{t('expenses.overview.empty')}</p>
          </div>
        ) : (
          <>
            <FiguresCard key={data.year} overview={data} />
            <OverviewTable overview={data} country={country} />
          </>
        )}
        <Missing overview={data} />
      </>
    );
  }

  return (
    <div className="customers-page">
      <ExpenseTabs />
      <div className="overview-year">
        <SelectField<string>
          id={`${id}-year`}
          label={t('expenses.overview.year')}
          value={String(year)}
          options={years.map((one) => ({ value: String(one), label: String(one) }))}
          onChange={(chosen) => setParams(chosen === String(thisYear) ? {} : { year: chosen })}
        />
      </div>
      <section
        className="customers-results overview-results"
        aria-label={title}
        aria-busy={load === 'loading'}
      >
        {results()}
      </section>
    </div>
  );
}

/** The year's figures, which name the chart's marks too, and the chart. */
function FiguresCard({ overview }: { overview: Overview }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { country } = session.workspace;
  const [pointed, setPointed] = useState<string | null>(null);
  const { year, thisMonth, months, total } = overview;
  const money = (amount: number) => formatMoney(amount, country, language);

  const month = months.find((one) => one.month === pointed);
  const shown = month ?? total;
  const isThisYear = thisMonth.startsWith(`${year}-`);
  let period = isThisYear ? t('expenses.overview.soFar', { period: String(year) }) : String(year);
  if (month !== undefined) {
    const name = monthName(month.month, language, 'year');
    period = month.month === thisMonth ? t('expenses.overview.soFar', { period: name }) : name;
  }

  return (
    <div className="card overview-card">
      <div>
        <h2 className="members-card-title overview-period">{period}</h2>
        <p className="members-card-intro">{t('expenses.overview.basis')}</p>
      </div>
      <dl className="overview-figures">
        {(['income', 'expenses', 'profit'] as const).map((figure) => (
          <div key={figure}>
            <dt>
              <FigureKey figure={figure} />
              {t(`expenses.overview.${figure}`)}
            </dt>
            <dd>
              <Money>{money(shown[figure])}</Money>
            </dd>
          </div>
        ))}
      </dl>
      <OverviewChart
        overview={overview}
        country={country}
        label={t('expenses.overview.chart', {
          year: String(year),
          income: apart(money(total.income)),
          expenses: apart(money(total.expenses)),
          profit: apart(money(total.profit)),
        })}
        pointed={pointed}
        onPoint={setPointed}
      />
    </div>
  );
}

/** What the figures leave out (§8). */
function Missing({ overview: { year, waiting } }: { overview: Overview }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { workspace = '' } = useParams();
  const id = useId();
  return (
    <section className="overview-missing" aria-labelledby={id}>
      <h2 id={id} className="members-card-title">
        {t('expenses.overview.missingTitle')}
      </h2>
      <ul>
        {waiting > 0 && (
          <li>
            {t('expenses.overview.waiting', {
              year: String(year),
              total: new Intl.NumberFormat(language).format(waiting),
            })}{' '}
            <Link to={expensesHref(workspace)} className="overview-link">
              {t('expenses.overview.waitingLink')}
            </Link>
          </li>
        )}
        <li>{t('expenses.overview.notEntered')}</li>
        <li>{t('expenses.overview.noTaxReturn')}</li>
      </ul>
    </section>
  );
}
