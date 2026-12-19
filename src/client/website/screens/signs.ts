// The two objects that aren't app screens: the floor's sign in all four languages, and the code pad
// on the glass door (SPEC-website §3.2).
import { directionOf } from '../../lib/preferences.ts';
import { h } from '../dom.ts';
import type { ScreenContext } from './shell.ts';

/** "Invoices" in each language, each in its own language and direction. */
const signWords = [
  ['en', 'Invoices'],
  ['sv', 'Fakturor'],
  ['de', 'Rechnungen'],
  ['ar', 'الفواتير'],
] as const;

export function languagesSign(): HTMLElement {
  return h(
    'div',
    { className: 'sign', dir: 'ltr' },
    signWords.map(([lang, word]) => h('p', { lang, dir: directionOf(lang) }, word)),
  );
}

export function securityKeypad(ctx: ScreenContext): HTMLElement {
  const { t } = ctx;
  return h(
    'div',
    { className: 'keypad', lang: ctx.language, dir: directionOf(ctx.language) },
    h('div', { className: 'keypad__title' }, t('screen.security.title')),
    h(
      'div',
      { className: 'keypad__code', dir: 'ltr' },
      Array.from({ length: 6 }, (_, i) => h('i', { className: i < 4 ? 'on' : '' })),
    ),
    h('div', { className: 'keypad__status' }, t('screen.security.prompt')),
  );
}
