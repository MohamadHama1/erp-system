// Expenses: a receipt and profit by month (SPEC-website §3.2). The receipt's VAT comes from the
// standard rate in force; the bars are relative heights, with no numbers to read off.
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import { h, isolate } from '../dom.ts';
import { isoDay } from '../facts.ts';
import { demoOf, money, shell, type ScreenContext } from './shell.ts';

const profitShape = [42, 55, 48, 63, 58, 71];

/** The VAT inside a price that includes it, rounded to the smallest unit. */
export function includedVat(gross: number, basisPoints: number): number {
  return Math.round((gross * basisPoints) / (10_000 + basisPoints));
}

export function expensesScreen(ctx: ScreenContext): HTMLElement {
  const { t } = ctx;
  const demo = demoOf(ctx);
  const standard = getJurisdiction(ctx.country).vat.rate('standard', isoDay(ctx.today));
  const vat = includedVat(demo.ticket, standard?.basisPoints ?? 0);
  const month = new Intl.DateTimeFormat(ctx.locale, { month: 'short' });
  const tallest = Math.max(...profitShape);
  const months = profitShape.map((_, i) =>
    month.format(
      new Date(ctx.today.getFullYear(), ctx.today.getMonth() - (profitShape.length - 1 - i), 15),
    ),
  );

  return shell(
    ctx,
    t('screen.expenses.title'),
    h(
      'div',
      { className: 'grid-2' },
      h(
        'div',
        { className: 'card' },
        h('h3', {}, t('screen.expenses.paidBy', { person: isolate(demo.employee) })),
        h(
          'div',
          { className: 'receipt' },
          h('b', {}, t('screen.expenses.receipt')),
          h('span', {}, t('screen.expenses.ticket')),
          h('span', {}, t('screen.expenses.total', { amount: money(ctx, demo.ticket) })),
          h('span', {}, t('screen.expenses.vat', { amount: money(ctx, vat) })),
        ),
      ),
      h(
        'div',
        { className: 'card' },
        h('h3', {}, t('screen.expenses.profit')),
        h(
          'div',
          { className: 'chart' },
          profitShape.map((value, i) =>
            h(
              'div',
              { className: 'chart__bar' },
              h('i', {
                className: i === profitShape.length - 1 ? 'on' : '',
                vars: { '--v': (value / tallest).toFixed(3) },
              }),
              h('small', {}, months[i]),
            ),
          ),
        ),
      ),
    ),
    4,
  );
}
