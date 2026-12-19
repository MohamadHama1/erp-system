// Calendar: a staff day with a double-booking warning and someone on leave (SPEC-website §3.2).
import { h, isolate } from '../dom.ts';
import type { MessageKey } from '../i18n.ts';
import { demoOf, shell, type ScreenContext } from './shell.ts';

interface Block {
  readonly person: number;
  /** The hour it starts; the day starts at 8. */
  readonly start: number;
  readonly hours: number;
  readonly label: MessageKey;
  readonly customer?: number;
  readonly kind?: 'clash' | 'leave';
}

const blocks: readonly Block[] = [
  { person: 0, start: 9, hours: 1.5, label: 'screen.calendar.meeting', customer: 0 },
  { person: 1, start: 10, hours: 2, label: 'screen.calendar.workshop', customer: 1 },
  { person: 1, start: 14, hours: 1, label: 'screen.calendar.visit', kind: 'clash' },
  { person: 1, start: 14.5, hours: 1, label: 'screen.calendar.call', kind: 'clash' },
  { person: 2, start: 8, hours: 9, label: 'screen.calendar.leave', kind: 'leave' },
  { person: 3, start: 13, hours: 2, label: 'screen.calendar.audit' },
];

export function calendarScreen(ctx: ScreenContext): HTMLElement {
  const { t } = ctx;
  const demo = demoOf(ctx);
  const people = [demo.owner, demo.manager, demo.employee, demo.bookkeeper];
  const clashAt = new Date(
    ctx.today.getFullYear(),
    ctx.today.getMonth(),
    ctx.today.getDate(),
    14,
    30,
  );
  const time = new Intl.DateTimeFormat(ctx.locale, { hour: '2-digit', minute: '2-digit' });

  return shell(
    ctx,
    t('screen.calendar.title'),
    h(
      'div',
      { className: 'cal' },
      h(
        'div',
        { className: 'cal__head' },
        people.map((name) => h('span', {}, name)),
      ),
      h(
        'div',
        { className: 'cal__grid' },
        blocks.map((block) =>
          h(
            'div',
            {
              className: block.kind ? `cal__block cal__block--${block.kind}` : 'cal__block',
              // The grid has one row per half hour, from 8:00 to 17:00.
              vars: {
                '--col': String(block.person + 1),
                '--start': String((block.start - 8) * 2 + 1),
                '--len': String(block.hours * 2),
              },
            },
            t(block.label, {
              customer: isolate(
                block.customer === undefined ? '' : (demo.customers[block.customer] ?? ''),
              ),
            }),
          ),
        ),
      ),
      h(
        'div',
        { className: 'cal__warn' },
        t('screen.calendar.clash', {
          person: isolate(demo.manager),
          time: isolate(time.format(clashAt)),
        }),
      ),
    ),
    5,
  );
}
