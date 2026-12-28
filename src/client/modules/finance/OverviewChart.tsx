// The overview's chart (SPEC-finance §8, T51). Income is a filled bar, expenses an outlined one and
// profit a line with dots, so the three differ in shape as well as colour. The frame around them is the
// app's own (components/chart), and the table under it has every number.
import { useCallback } from 'react';
import { monthsOf, type Figures, type Overview } from '../../../shared/finance/overview.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { MonthChart } from '../../components/chart/MonthChart.tsx';
import type { ChartRoom } from '../../components/chart/month-plan.ts';
import { outline, planChart } from './overview-chart.ts';

/** The same mark as in the chart, for the name beside it. */
export function FigureKey({ figure }: { figure: keyof Figures }) {
  return (
    <svg className="overview-key" viewBox="0 0 20 14" aria-hidden="true">
      {figure === 'income' && (
        <rect className="chart-income" x="3" y="1" width="14" height="12" rx="3" />
      )}
      {figure === 'expenses' && (
        <rect
          className="overview-expenses"
          x="3.75"
          y="1.75"
          width="12.5"
          height="10.5"
          rx="2.5"
          strokeWidth={outline}
        />
      )}
      {figure === 'profit' && (
        <>
          <path className="overview-profit" d="M0 7H20" />
          <circle className="overview-dot" cx="10" cy="7" r="4" />
        </>
      )}
    </svg>
  );
}

interface OverviewChartProps {
  overview: Overview;
  country: CountryCode;
  /** The year's figures in one sentence. */
  label: string;
  /** The month that's pointed at, `2026-12`. */
  pointed: string | null;
  onPoint: (month: string | null) => void;
}

export function OverviewChart({ overview, ...frame }: OverviewChartProps) {
  const { year, months, thisMonth } = overview;
  const plan = useCallback(
    (room: ChartRoom) => planChart(monthsOf(year), months, room),
    [year, months],
  );
  return (
    <MonthChart plan={plan} thisMonth={thisMonth} {...frame}>
      {({ months: planned, line }) => (
        <>
          {planned.map(({ month, income, expenses }) => (
            <g key={month}>
              {income !== null && <path className="chart-income" d={income} />}
              {expenses !== null && (
                <path className="overview-expenses" d={expenses} strokeWidth={outline} />
              )}
            </g>
          ))}
          <path className="overview-profit-gap" d={line} />
          <path className="overview-profit" d={line} />
          {planned.map(({ month, profit }) =>
            profit === null ? null : (
              <circle key={month} className="overview-dot" cx={profit.x} cy={profit.y} r={4} />
            ),
          )}
        </>
      )}
    </MonthChart>
  );
}
