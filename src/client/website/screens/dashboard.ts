// The dashboard: today's figures, and three things that wait (SPEC-website §3.2).
import { h, isolate } from '../dom.ts';
import { invoiceTotals } from './invoices.ts';
import { demoOf, money, shell, type ScreenContext } from './shell.ts';

export function dashboardScreen(ctx: ScreenContext): HTMLElement {
  const { t } = ctx;
  const demo = demoOf(ctx);
  const { totals } = invoiceTotals(ctx);
  const waits = (kind: string, text: string, aside: string) =>
    h(
      'div',
      { className: 'row' },
      h('i', { className: `dot ${kind}` }),
      text,
      h('span', {}, aside),
    );

  return shell(
    ctx,
    t('screen.dashboard.title'),
    h(
      'div',
      { className: 'rows' },
      h(
        'div',
        { className: 'grid-3' },
        h('div', { className: 'kpi kpi--lime' }, t('screen.dashboard.tasksDue'), h('b', {}, '3')),
        h(
          'div',
          { className: 'kpi kpi--violet' },
          t('screen.dashboard.openInvoices'),
          h('b', {}, '2'),
        ),
        h(
          'div',
          { className: 'kpi kpi--peach' },
          t('screen.dashboard.leaveToApprove'),
          h('b', {}, '1'),
        ),
      ),
      h(
        'div',
        { className: 'card' },
        h('h3', {}, t('screen.dashboard.waiting')),
        h(
          'div',
          { className: 'rows' },
          waits(
            'dot--late',
            t('screen.dashboard.overdue', {
              invoice: isolate(`${t('screen.invoice')} ${demo.invoiceNumber}`),
            }),
            money(ctx, totals.total),
          ),
          waits('', t('screen.dashboard.leaveAsked', { person: isolate(demo.employee) }), ''),
          waits(
            '',
            t('screen.dashboard.expense', { person: isolate(demo.manager) }),
            money(ctx, demo.ticket),
          ),
        ),
      ),
    ),
    0,
  );
}
