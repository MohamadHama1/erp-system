// The overview's chart (SPEC-finance §8, T51): our own SVG. Income is a filled bar, expenses an
// outlined one and profit a line with dots, so the three differ in shape as well as colour. A screen
// reader hears one sentence, and the table under it has every number.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { monthsOf, type Figures, type Overview } from '../../../shared/finance/overview.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { monthName } from './month-name.ts';
import { chartEdges, outline, planChart } from './overview-chart.ts';

/** The same mark as in the chart, for the name beside it. */
export function FigureKey({ figure }: { figure: keyof Figures }) {
  return (
    <svg className="overview-key" viewBox="0 0 20 14" aria-hidden="true">
      {figure === 'income' && (
        <rect className="overview-income" x="3" y="1" width="14" height="12" rx="3" />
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

/** Below this, a month has room for one letter. */
const roomForName = 44;
/** A digit at the axis' size, on the safe side. */
const letterWidth = 7;

interface OverviewChartProps {
  overview: Overview;
  country: CountryCode;
  /** The year's figures in one sentence. */
  label: string;
  /** The month that's pointed at, `2026-12`. */
  pointed: string | null;
  onPoint: (month: string | null) => void;
}

export function OverviewChart({ overview, country, label, pointed, onPoint }: OverviewChartProps) {
  const { language, direction } = usePreferences();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const rtl = direction === 'rtl';

  // Drawn in real pixels, so its text and lines stay as they are on every screen.
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const measure = () =>
      setSize({ width: Math.floor(element.clientWidth), height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { year, months } = overview;
  const drawn = useMemo(() => {
    const number = new Intl.NumberFormat(language, {
      notation: 'compact',
      maximumFractionDigits: 1,
    });
    // Arabic writes "100 thousand" from right to left, also inside a chart.
    const written = (value: number) =>
      rtl ? `\u2067${number.format(value / 100)}\u2069` : number.format(value / 100);
    const names = monthsOf(year);
    // What the amounts need doesn't depend on the width.
    const { ticks } = planChart(names, months, { ...size, axis: 0, rtl });
    const longest = Math.max(...ticks.map(({ value }) => written(value).length));
    const axis = longest * letterWidth + 12;
    return { plan: planChart(names, months, { ...size, axis, rtl }), axis, written };
  }, [year, months, size, language, rtl]);

  const { plan, axis, written } = drawn;
  const { width, height } = size;
  const currency = new Intl.NumberFormat(language, {
    style: 'currency',
    currency: getJurisdiction(country).currency.code,
  })
    .formatToParts(0)
    .find(({ type }) => type === 'currency')?.value;
  /** Where the amounts end, next to the chart, and where its lines run. */
  const amountsAt = rtl ? width - axis + 8 : axis - 8;
  const besideAxis = rtl ? 'start' : 'end';
  const [from, to] = rtl ? [0, width - axis] : [axis, width];
  const nameStyle = (plan.months[0]?.width ?? 0) < roomForName ? 'narrow' : 'short';

  return (
    <div ref={box} className="overview-chart">
      {width > 0 && (
        <svg
          role="img"
          aria-label={label}
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') onPoint(null);
          }}
        >
          <text className="overview-axis" x={amountsAt} y={12} textAnchor={besideAxis}>
            {currency}
          </text>
          {plan.months.map(({ month, x, width: strip }) =>
            month === pointed ? (
              <rect
                key={month}
                className="overview-strip"
                x={x}
                y={chartEdges.top - 8}
                width={strip}
                height={height - chartEdges.top + 8}
                rx={6}
              />
            ) : null,
          )}
          {plan.ticks.map(({ value, y }) => (
            <g key={value}>
              <path
                className={value === 0 ? 'overview-zero' : 'overview-grid'}
                d={`M${from} ${Math.round(y) + 0.5}H${to}`}
              />
              <text className="overview-axis" x={amountsAt} y={y + 4} textAnchor={besideAxis}>
                {written(value)}
              </text>
            </g>
          ))}
          {plan.months.map(({ month, income, expenses, x, width: strip }) => (
            <g key={month}>
              {income !== null && <path className="overview-income" d={income} />}
              {expenses !== null && (
                <path className="overview-expenses" d={expenses} strokeWidth={outline} />
              )}
              <text
                className="overview-axis"
                data-now={month === overview.thisMonth}
                x={x + strip / 2}
                y={height - 8}
                textAnchor="middle"
              >
                {monthName(month, language, nameStyle)}
              </text>
            </g>
          ))}
          <path className="overview-profit-gap" d={plan.line} />
          <path className="overview-profit" d={plan.line} />
          {plan.months.map(({ month, profit }) =>
            profit === null ? null : (
              <circle key={month} className="overview-dot" cx={profit.x} cy={profit.y} r={4} />
            ),
          )}
          {plan.months.map(({ month, profit, x, width: strip }) =>
            profit === null ? null : (
              <rect
                key={month}
                className="overview-touch"
                x={x}
                y={0}
                width={strip}
                height={height}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse') onPoint(month);
                }}
                onPointerUp={(event) => {
                  // A finger has nothing to point with: a tap shows the month, and another hides it.
                  if (event.pointerType !== 'mouse') onPoint(month === pointed ? null : month);
                }}
              />
            ),
          )}
        </svg>
      )}
    </div>
  );
}
