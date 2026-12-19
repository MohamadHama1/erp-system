// Quotes and invoices: an issued, locked invoice, and the fields the country requires with their
// legal references (SPEC-website §3.2). Totals come from the jurisdiction module's own arithmetic.
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import { calculateTotals, type Totals } from '../../../shared/jurisdiction/money.ts';
import type { InvoiceFieldId, VatRate } from '../../../shared/jurisdiction/types.ts';
import { h, isolate } from '../dom.ts';
import { formatPercent, isoDay } from '../facts.ts';
import type { MessageKey } from '../i18n.ts';
import { invoiceSituation } from './demo.ts';
import { demoOf, longDate, money, shell, type ScreenContext } from './shell.ts';

/** 32 hours of consulting and one workshop, at the standard rate (quantities in thousandths). */
export function invoiceTotals(ctx: ScreenContext): { totals: Totals; standard: VatRate } {
  const demo = demoOf(ctx);
  const standard = getJurisdiction(ctx.country).vat.rate('standard', isoDay(ctx.today));
  if (!standard) throw new Error('No standard VAT rate in force.');
  const lines = [
    { quantity: 32_000, unitPrice: demo.hourly, basisPoints: standard.basisPoints },
    { quantity: 1_000, unitPrice: demo.workshop, basisPoints: standard.basisPoints },
  ];
  return { totals: calculateTotals(lines, { smallBusinessExempt: false }), standard };
}

/** The fields this invoice must carry. */
export const invoiceFields = (ctx: ScreenContext) =>
  getJurisdiction(ctx.country).invoiceRules.fieldsFor(invoiceSituation(ctx.country));

/** A field's name in the visitor's language. Fields the screens never show fall back to their id. */
function fieldLabel(ctx: ScreenContext, id: InvoiceFieldId): string {
  const key = `screen.field.${id}`;
  const label = ctx.t(key as MessageKey);
  return label === key ? id : label;
}

export function invoicesScreen(ctx: ScreenContext): HTMLElement {
  const { t } = ctx;
  const demo = demoOf(ctx);
  const { totals, standard } = invoiceTotals(ctx);
  const fields = invoiceFields(ctx);
  const line = (label: string, amount: number, className = '') =>
    h('tr', { className }, h('td', {}, label), h('td', {}, money(ctx, amount)));

  return shell(
    ctx,
    isolate(`${t('screen.invoice')} ${demo.invoiceNumber}`),
    h(
      'div',
      { className: 'grid-2' },
      h(
        'div',
        { className: 'doc' },
        h(
          'div',
          { className: 'doc__head' },
          h('b', {}, t('screen.invoice')),
          h('span', {}, longDate(ctx, ctx.today)),
        ),
        h('div', {}, demo.customers[0]),
        h(
          'table',
          {},
          h(
            'tbody',
            {},
            line(t('screen.invoices.consulting'), totals.lineNets[0] ?? 0),
            line(t('screen.invoices.workshop'), totals.lineNets[1] ?? 0),
            line(
              t('screen.invoices.vat', {
                rate: isolate(formatPercent(standard.basisPoints, ctx.locale)),
              }),
              totals.vat,
            ),
            line(t('screen.invoices.total'), totals.total, 'total'),
          ),
        ),
        h('div', { className: 'locked' }, t('screen.invoices.locked')),
      ),
      h(
        'div',
        { className: 'card' },
        h('h3', {}, t('screen.invoices.fields', { n: fields.length })),
        h(
          'ul',
          { className: 'fields' },
          fields.map((field) =>
            h('li', {}, fieldLabel(ctx, field.id), h('small', { dir: 'ltr' }, field.reference)),
          ),
        ),
      ),
    ),
    3,
  );
}
