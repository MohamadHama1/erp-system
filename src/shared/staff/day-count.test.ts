// What leave costs (SPEC-staff §7, T35), against a table checked by hand with both countries'
// calendars: weekends, public holidays, half days and a leave across the new year.
import { describe, expect, it } from 'vitest';
import { countLeave, overlaps, sharedPart, type LeaveSpan } from './day-count.ts';
import type { IsoDate } from '../jurisdiction/types.ts';

const whole = (firstDay: IsoDate, lastDay: IsoDate = firstDay): LeaveSpan => ({
  firstDay,
  firstPart: 'morning',
  lastDay,
  lastPart: 'afternoon',
});
const se = { country: 'SE', state: null, municipalDays: [] } as const;
const nw = { country: 'DE', state: 'NW', municipalDays: [] } as const;
const berlin = { country: 'DE', state: 'BE', municipalDays: [] } as const;
const noState = { country: 'DE', state: null, municipalDays: [] } as const;
const dresden = { country: 'DE', state: 'SN', municipalDays: [] } as const;
/** One of Sachsen's towns where Fronleichnam is a day off. */
const sorbian = { ...dresden, municipalDays: ['corpus-christi'] } as const;

describe('the days leave costs', () => {
  it.each([
    // The spec's own three examples.
    ['Sweden, Midsummer Eve in it', se, whole('2026-06-15', '2026-06-26'), 9, ['Midsommarafton']],
    [
      'Nordrhein-Westfalen, Fronleichnam',
      nw,
      whole('2026-06-01', '2026-06-05'),
      4,
      ['Fronleichnam'],
    ],
    ['Berlin, the same week', berlin, whole('2026-06-01', '2026-06-05'), 5, []],
    // Fronleichnam again, which only some of Sachsen's towns have.
    ['Sachsen, the same week', dresden, whole('2026-06-01', '2026-06-05'), 5, []],
    [
      'Sachsen, in a town with Fronleichnam',
      sorbian,
      whole('2026-06-01', '2026-06-05'),
      4,
      ['Fronleichnam'],
    ],
    // A town-only day of another state counts for nothing.
    [
      'Berlin, with another state’s town-only day',
      { ...berlin, municipalDays: ['corpus-christi'] },
      whole('2026-06-01', '2026-06-05'),
      5,
      [],
    ],
    // Without a state, only the days every state has.
    ['Germany without a state', noState, whole('2026-06-01', '2026-06-05'), 5, []],
    ['one Monday', se, whole('2026-06-15'), 1, []],
    ['a weekend', se, whole('2026-06-13', '2026-06-14'), 0, []],
    ['Friday to Monday', se, whole('2026-06-12', '2026-06-15'), 2, []],
    // Easter 2026: Good Friday 3 April, Easter Monday 6 April.
    [
      'Easter in Sweden',
      se,
      whole('2026-03-30', '2026-04-10'),
      8,
      ['Långfredagen', 'Annandag påsk'],
    ],
    [
      'Easter in Germany',
      berlin,
      whole('2026-03-30', '2026-04-10'),
      8,
      ['Karfreitag', 'Ostermontag'],
    ],
    // Thursday 24 and 31 December are eves the Swedish law treats like Sundays. Germany's doesn't.
    [
      'Christmas in Sweden, across the new year',
      se,
      whole('2026-12-21', '2027-01-08'),
      10,
      ['Julafton', 'Juldagen', 'Nyårsafton', 'Nyårsdagen', 'Trettondedag jul'],
    ],
    [
      'Christmas in Berlin, across the new year',
      berlin,
      whole('2026-12-21', '2027-01-08'),
      13,
      ['1. Weihnachtstag', 'Neujahr'],
    ],
  ] as const)('%s', (_, company, leave, days, holidays) => {
    const count = countLeave(leave, company);
    expect(count.halfDays / 2).toBe(days);
    expect(count.holidays.map((holiday) => holiday.name)).toEqual(holidays);
  });

  it.each([
    ['a morning', whole('2026-06-15'), 'morning', 'morning', 0.5],
    ['an afternoon', whole('2026-06-15'), 'afternoon', 'afternoon', 0.5],
    ['from midday on Monday', whole('2026-06-15', '2026-06-17'), 'afternoon', 'afternoon', 2.5],
    ['until midday on Wednesday', whole('2026-06-15', '2026-06-17'), 'morning', 'morning', 2.5],
    ['from midday until midday', whole('2026-06-15', '2026-06-17'), 'afternoon', 'morning', 2],
    // A half day on a day off costs nothing, so nothing is taken from the days beside it.
    ['from midday on a Sunday', whole('2026-06-14', '2026-06-15'), 'afternoon', 'afternoon', 1],
    ['until midday on Midsummer Eve', whole('2026-06-18', '2026-06-19'), 'morning', 'morning', 1],
  ] as const)('%s', (_, leave, firstPart, lastPart, days) => {
    expect(countLeave({ ...leave, firstPart, lastPart }, se).halfDays / 2).toBe(days);
  });
});

describe('two spans', () => {
  const monToWed = whole('2026-06-15', '2026-06-17');

  it.each([
    ['the same days', monToWed, true],
    ['one day in common', whole('2026-06-17', '2026-06-19'), true],
    ['one inside the other', whole('2026-06-16'), true],
    ['the day after', whole('2026-06-18'), false],
    ['the day before', whole('2026-06-12', '2026-06-14'), false],
  ] as const)('%s', (_, other, expected) => {
    expect(overlaps(monToWed, other)).toBe(expected);
    expect(overlaps(other, monToWed)).toBe(expected);
  });

  it('can share a day when one ends at midday and the other starts then', () => {
    const morning: LeaveSpan = { ...whole('2026-06-15'), lastPart: 'morning' };
    const afternoon: LeaveSpan = { ...whole('2026-06-15', '2026-06-16'), firstPart: 'afternoon' };
    expect(overlaps(morning, afternoon)).toBe(false);
    expect(overlaps(morning, whole('2026-06-15'))).toBe(true);
    expect(sharedPart(morning, afternoon)).toBeUndefined();
  });

  it('have a part in common, to the half day', () => {
    const toMidday: LeaveSpan = { ...whole('2026-06-11', '2026-06-16'), lastPart: 'morning' };
    const expected = { ...monToWed, lastDay: '2026-06-16', lastPart: 'morning' };
    expect(sharedPart(monToWed, toMidday)).toEqual(expected);
    expect(sharedPart(toMidday, monToWed)).toEqual(expected);
    expect(sharedPart(monToWed, whole('2026-06-16'))).toEqual(whole('2026-06-16'));
  });
});
