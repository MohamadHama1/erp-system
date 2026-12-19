// What every app screen on the website shares: the app's frame, and the visitor's language,
// direction and number formats (SPEC-website §10.1).
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { directionOf, type Language } from '../../lib/preferences.ts';
import { h, isolate } from '../dom.ts';
import { formatMoney } from '../facts.ts';
import type { Translate } from '../i18n.ts';
import { demoCompanies, type DemoCompany } from './demo.ts';

export interface ScreenContext {
  readonly country: CountryCode;
  readonly language: Language;
  readonly t: Translate;
  /** How numbers, money and dates are written: `formatLocales[language]`. */
  readonly locale: string;
  readonly today: Date;
}

export const demoOf = (ctx: ScreenContext): DemoCompany => demoCompanies[ctx.country];

/** An amount in the company's currency, written the visitor's way, kept in order in Arabic. */
export const money = (ctx: ScreenContext, minor: number): string =>
  isolate(formatMoney(ctx.country, minor, ctx.locale));

export const longDate = (ctx: ScreenContext, date: Date): string =>
  new Intl.DateTimeFormat(ctx.locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(
    date,
  );

/** Noon on the day `days` before today, so a change of clocks never moves the date. */
export function daysBefore(today: Date, days: number): Date {
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - days, 12);
}

/** The app's frame: the side rail with one module lit, the title, the company and "Demo data". */
export function shell(ctx: ScreenContext, title: string, body: Node, rail: number): HTMLElement {
  const icons = Array.from({ length: 7 }, (_, i) => h('i', { className: i === rail ? 'on' : '' }));
  return h(
    'div',
    { className: 'screen', dir: directionOf(ctx.language), lang: ctx.language },
    h('div', { className: 'screen__rail' }, icons),
    h(
      'div',
      { className: 'screen__main' },
      h(
        'div',
        { className: 'screen__top' },
        h('span', { className: 'screen__title' }, title),
        h('span', { className: 'screen__company' }, demoOf(ctx).company),
        h('span', { className: 'screen__tag' }, ctx.t('screen.demo')),
      ),
      body,
    ),
  );
}
