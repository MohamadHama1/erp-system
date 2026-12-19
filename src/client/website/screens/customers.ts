// Customers: the list and one customer's timeline (SPEC-website §3.2).
import { h, isolate } from '../dom.ts';
import { daysBefore, demoOf, shell, type ScreenContext } from './shell.ts';

export function customersScreen(ctx: ScreenContext): HTMLElement {
  const { t } = ctx;
  const demo = demoOf(ctx);
  const weekday = new Intl.DateTimeFormat(ctx.locale, { weekday: 'short' });
  const dayMonth = new Intl.DateTimeFormat(ctx.locale, { day: 'numeric', month: 'short' });
  const event = (when: string, what: string) =>
    h('div', { className: 'row' }, h('i', { className: 'dot' }), what, h('span', {}, when));

  return shell(
    ctx,
    t('screen.customers.title'),
    h(
      'div',
      { className: 'grid-2' },
      h(
        'div',
        { className: 'rows' },
        demo.customers.map((name, i) =>
          h(
            'div',
            { className: i === 0 ? 'row row--on' : 'row' },
            name,
            h('span', {}, i === 0 ? t('screen.customers.company') : ''),
          ),
        ),
      ),
      h(
        'div',
        { className: 'card' },
        h('h3', {}, demo.customers[0]),
        h(
          'div',
          { className: 'rows' },
          event(t('screen.today'), isolate(`${t('screen.invoice')} ${demo.invoiceNumber}`)),
          event(
            weekday.format(daysBefore(ctx.today, 3)),
            t('screen.customers.note', { person: isolate(demo.manager) }),
          ),
          event(
            dayMonth.format(daysBefore(ctx.today, 14)),
            t('screen.customers.accepted', {
              quote: isolate(`${t('screen.quote')} ${demo.quoteNumber}`),
            }),
          ),
          event(dayMonth.format(daysBefore(ctx.today, 18)), t('screen.customers.visit')),
        ),
      ),
    ),
    2,
  );
}
