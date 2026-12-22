import { describe, expect, it } from 'vitest';
import type { LeaveYear } from '../../../shared/jurisdiction/types.ts';
import { signedHalfDaysFrom, typedDays, yearText } from './balance-view.ts';

const swedish: LeaveYear = { start: '2026-04-01', end: '2027-03-31' };
const german: LeaveYear = { start: '2026-01-01', end: '2026-12-31' };

describe('a leave year’s name', () => {
  it('is its calendar year, or the two it lies in', () => {
    expect(yearText(german, 'de')).toBe('2026');
    expect(yearText(swedish, 'sv')).toBe('2026/27');
    expect(yearText({ start: '2099-04-01', end: '2100-03-31' }, 'en')).toBe('2099/00');
  });

  it('has the reader’s own digits, without a thousands separator', () => {
    expect(yearText(swedish, 'ar-EG')).toBe('٢٠٢٦/٢٧');
  });
});

describe('days added or taken off, as typed', () => {
  it.each([
    ['3', 6],
    ['+3', 6],
    ['2,5', 5],
    ['-2.5', -5],
    ['−2', -4], // the minus sign Swedish text has
    ['–2', -4], // an en dash
    ['- 2', -4],
    ['-٢٫٥', -5],
    ['\u061C-2', -4], // the mark Arabic numbers start with
    ['\u200E-2', -4],
    ['0', 0],
    ['-0', 0],
    ['', 0],
    ['  ', 0],
  ])('reads %j', (typed, halfDays) => {
    // Never minus zero, which JSON and a comparison treat differently.
    expect(Object.is(signedHalfDaysFrom(typed), halfDays)).toBe(true);
  });

  it.each(['three', '2.3', '--2', '2-', '-', '+', '60.5', '-60,5', '1000'])(
    'refuses %j',
    (typed) => {
      expect(signedHalfDaysFrom(typed)).toBeUndefined();
    },
  );

  it('takes 60 days either way', () => {
    expect([signedHalfDaysFrom('60'), signedHalfDaysFrom('-60')]).toEqual([120, -120]);
  });

  it('gives back what it wrote, in every language', () => {
    for (const language of ['en', 'sv', 'de', 'ar', 'ar-EG']) {
      for (const halfDays of [-120, -5, 3, 40]) {
        expect(signedHalfDaysFrom(typedDays(halfDays, language))).toBe(halfDays);
      }
    }
  });

  it('starts empty when there is nothing', () => {
    expect(typedDays(0, 'en')).toBe('');
  });
});
