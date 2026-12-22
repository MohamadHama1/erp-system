import { createInstance } from 'i18next';
import { describe, expect, it } from 'vitest';
import type { LeaveSpan } from '../../../shared/staff/day-count.ts';
import en from '../../i18n/en.json';
import sv from '../../i18n/sv.json';
import { dayProblemText, daysOf, spanText } from './leave-format.ts';

const i18n = createInstance();
await i18n.init({ lng: 'en', resources: { en: { translation: en }, sv: { translation: sv } } });
const t = i18n.getFixedT('en');

/** Whether Intl puts spaces around its dash, and which, changes between its versions. */
const plain = (text: string) => text.replace(/\s*–\s*/g, '–');
const span = (change: Partial<LeaveSpan> = {}): LeaveSpan => ({
  firstDay: '2027-02-08',
  firstPart: 'morning',
  lastDay: '2027-02-12',
  lastPart: 'afternoon',
  ...change,
});
const inEnglish = (change?: Partial<LeaveSpan>) => plain(spanText(span(change), 'en-GB', t));

describe('the days of a leave', () => {
  it('reads as the reader writes dates', () => {
    expect(plain(daysOf(span(), 'en-GB'))).toBe('8–12 Feb 2027');
    expect(plain(daysOf(span(), 'sv'))).toMatch(/^8.12 feb\.? 2027$/);
    expect(daysOf(span({ lastDay: '2027-02-08' }), 'en-GB')).toBe('8 Feb 2027');
  });

  it('says where a half day is', () => {
    expect(inEnglish()).toBe('8–12 Feb 2027');
    expect(inEnglish({ firstPart: 'afternoon' })).toBe('8–12 Feb 2027 (from midday)');
    expect(inEnglish({ lastPart: 'morning' })).toBe('8–12 Feb 2027 (until midday)');
    expect(inEnglish({ firstPart: 'afternoon', lastPart: 'morning' })).toBe(
      '8–12 Feb 2027 (from midday, until midday)',
    );
    const one = { lastDay: '2027-02-08' } as const;
    expect(inEnglish({ ...one, lastPart: 'morning' })).toBe('8 Feb 2027 (morning)');
    expect(inEnglish({ ...one, firstPart: 'afternoon' })).toBe('8 Feb 2027 (afternoon)');
  });
});

describe('what’s wrong with a day', () => {
  const days = { min: '2026-12-28', max: '2027-01-12', startDate: '2027-01-04' };
  it.each([
    ['before-first', 'The last day is before the first.'],
    ['no-working-day', 'There’s no working day in these days.'],
    ['before-start', 'You started on 4 January 2027. Choose that day or a later one.'],
    ['too-early', 'Choose 28 December 2026 or a later day.'],
    ['sick-too-early', 'Choose 28 December 2026 or a later day.'],
    ['too-late', 'Choose 12 January 2027 or an earlier day.'],
    ['sick-too-late', 'Choose 12 January 2027 or an earlier day.'],
    // Zod's own code for a date that isn't one.
    ['invalid_format', 'Enter a whole date.'],
  ])('%s: %s', (code, text) => {
    expect(dayProblemText(code, days, 'en-GB', t)).toBe(text);
  });
});
