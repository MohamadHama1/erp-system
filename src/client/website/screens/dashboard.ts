// The dashboard: today's figures and three alerts (SPEC-website §3.2).
import { h, isolate } from '../dom.ts';
import { invoiceTotals } from './invoices.ts';
import { demoOf, money, shell, type ScreenContext } from './shell.ts';

export function dashboardScreen(ctx: ScreenContext): HTMLElement {
  const { t } = ctx;
  const demo = demoOf(ctx);
  const { totals } = invoiceTotals(ctx);
  const workshopTime = new Intl.DateTimeFormat(ctx.locale, { hour: '2-digit', minute: '2-digit' });
  const ten = new Date(ctx.today.getFullYear(), ctx.today.getMonth(), ctx.today.getDate(), 10);
  const alert = (kind: string, text: string, aside: string) =>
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
        h('h3', {}, t('screen.dashboard.alerts')),
        h(
          'div',
          { className: 'rows' },
          alert(
            'dot--late',
            t('screen.dashboard.overdue', {
              invoice: isolate(`${t('screen.invoice')} ${demo.invoiceNumber}`),
            }),
            money(ctx, totals.total),
          ),
          alert(
            '',
            t('screen.dashboard.workshop', { customer: isolate(demo.customers[1]) }),
            isolate(workshopTime.format(ten)),
          ),
          alert(
            'dot--ok',
            t('screen.dashboard.leaveAsked', { person: isolate(demo.employee) }),
            '',
          ),
        ),
      ),
    ),
    0,
  );
}
