// The frame of a chart with one strip a month (SPEC-finance §8, T51; SPEC-insights §5, T54): our own SVG,
// with round amounts along the side and the months under it. Whoever uses it draws the marks. A screen
// reader hears one sentence, and there's always a table with every number.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { currencies } from '../../../shared/jurisdiction/currency.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { monthName } from './month-name.ts';
import { chartEdges, type ChartRoom, type MonthPlan } from './month-plan.ts';

/** Below this, a month has room for one letter. */
const roomForName = 44;
/** A digit at the axis' size, on the safe side. */
const letterWidth = 7;

interface MonthChartProps<P extends MonthPlan> {
  /** Where everything goes in the room there is. The same function until the figures change. */
  plan: (room: ChartRoom) => P;
  /** The marks. */
  children: (plan: P) => ReactNode;
  country: CountryCode;
  /** The month it is at the company, `2026-12`. The ones after it haven't come. */
  thisMonth: string;
  /** All the figures in one sentence. */
  label: string;
  /** The month that's pointed at. */
  pointed: string | null;
  onPoint: (month: string | null) => void;
}

export function MonthChart<P extends MonthPlan>({
  plan: planFor,
  children,
  country,
  thisMonth,
  label,
  pointed,
  onPoint,
}: MonthChartProps<P>) {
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

  const { plan, axis, written } = useMemo(() => {
    const number = new Intl.NumberFormat(language, {
      notation: 'compact',
      maximumFractionDigits: 1,
    });
    // Arabic writes "100 thousand" from right to left, also inside a chart.
    const written = (value: number) =>
      rtl ? `\u2067${number.format(value / 100)}\u2069` : number.format(value / 100);
    // What the amounts need doesn't depend on the width.
    const { ticks } = planFor({ ...size, axis: 0, rtl });
    const longest = Math.max(...ticks.map(({ value }) => written(value).length));
    const axis = longest * letterWidth + 12;
    return { plan: planFor({ ...size, axis, rtl }), axis, written };
  }, [planFor, size, language, rtl]);

  const { width, height } = size;
  const currency = new Intl.NumberFormat(language, {
    style: 'currency',
    currency: currencies[country].code,
  })
    .formatToParts(0)
    .find(({ type }) => type === 'currency')?.value;
  /** Where the amounts end, next to the chart, and where its lines run. */
  const amountsAt = rtl ? width - axis + 8 : axis - 8;
  const besideAxis = rtl ? 'start' : 'end';
  const [from, to] = rtl ? [0, width - axis] : [axis, width];
  const nameStyle = (plan.months[0]?.width ?? 0) < roomForName ? 'narrow' : 'short';

  return (
    <div ref={box} className="month-chart">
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
          <text className="chart-axis" x={amountsAt} y={12} textAnchor={besideAxis}>
            {currency}
          </text>
          {plan.months.map(({ month, x, width: strip }) =>
            month === pointed ? (
              <rect
                key={month}
                className="chart-strip"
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
                className={value === 0 ? 'chart-zero' : 'chart-grid'}
                d={`M${from} ${Math.round(y) + 0.5}H${to}`}
              />
              <text className="chart-axis" x={amountsAt} y={y + 4} textAnchor={besideAxis}>
                {written(value)}
              </text>
            </g>
          ))}
          {plan.months.map(({ month, x, width: strip }) => (
            <text
              key={month}
              className="chart-axis"
              data-now={month === thisMonth}
              x={x + strip / 2}
              y={height - 8}
              textAnchor="middle"
            >
              {monthName(month, language, nameStyle)}
            </text>
          ))}
          {children(plan)}
          {plan.months.map(({ month, x, width: strip }) =>
            month > thisMonth ? null : (
              <rect
                key={month}
                className="chart-touch"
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
