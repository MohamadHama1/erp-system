// Staff and leave: a leave request with the legal minimum, and the next public holidays
// (SPEC-website §3.2). Bayern's holidays for the German company, from the jurisdiction module.
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { Holiday } from '../../../shared/jurisdiction/types.ts';
import { h, isolate } from '../dom.ts';
import { isoDay } from '../facts.ts';
import { demoOf, longDate, shell, type ScreenContext } from './shell.ts';

/** Leave already taken this year by the employee on the screen. */
export const daysTaken = 12;

/** The next public holidays from today, carrying on into next year. */
export function upcomingHolidays(ctx: ScreenContext, count: number): Holiday[] {
  const jurisdiction = getJurisdiction(ctx.country);
  const state = demoOf(ctx).state;
  const options = state ? { state } : {};
  const year = ctx.today.getFullYear();
  const today = isoDay(ctx.today);
  return [...jurisdiction.holidays(year, options), ...jurisdiction.holidays(year + 1, options)]
    .filter((day) => day.date >= today)
    .slice(0, count);
}

export function staffScreen(ctx: ScreenContext): HTMLElement {
  const { t } = ctx;
  const demo = demoOf(ctx);
  const minimum = getJurisdiction(ctx.country).leave.minimumDays(5);
  const row = (label: string, value: string | number) =>
    h('div', { className: 'row' }, label, h('span', {}, value));
  const holidayLanguage = ctx.country === 'SE' ? 'sv' : 'de';

  return shell(
    ctx,
    t('screen.staff.title'),
    h(
      'div',
      { className: 'grid-2' },
      h(
        'div',
        { className: 'card' },
        h('h3', {}, t('screen.staff.request', { person: isolate(demo.employee) })),
        h(
          'div',
          { className: 'rows' },
          row(t('screen.staff.minimum'), minimum),
          row(t('screen.staff.left'), minimum - daysTaken),
          row(t('screen.staff.approver'), demo.manager),
        ),
        h(
          'div',
          { className: 'approve' },
          h('span', {}, t('screen.staff.approve')),
          h('span', {}, t('screen.staff.reject')),
        ),
      ),
      h(
        'div',
        { className: 'card holidays' },
        h(
          'h3',
          {},
          demo.state
            ? t('screen.staff.holidaysIn', { state: t('screen.staff.bavaria') })
            : t('screen.staff.holidays'),
        ),
        h(
          'div',
          { className: 'rows' },
          upcomingHolidays(ctx, 4).map((day) =>
            h(
              'div',
              { className: 'row' },
              // The official name, in the country's own language.
              h('b', { lang: holidayLanguage }, day.name),
              h('span', {}, longDate(ctx, new Date(`${day.date}T12:00:00`))),
            ),
          ),
        ),
      ),
    ),
    6,
  );
}
