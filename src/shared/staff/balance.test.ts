// The leave balance (SPEC-staff §7, T36), against sums done by hand with both countries' calendars:
// what a leave year gives, what's taken from it, and leave across two years. In half days, as
// everywhere: 50 is 25 days.
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../jurisdiction/types.ts';
import {
  balanceIn,
  leaveYears,
  leftAfter,
  yearNumber,
  type BalanceTerms,
  type CountedLeave,
} from './balance.ts';
import type { LeaveSpan } from './day-count.ts';

const se = { country: 'SE', state: null, municipalDays: [] } as const;
const berlin = { country: 'DE', state: 'BE', municipalDays: [] } as const;
const swedishYear = { start: '2026-04-01', end: '2027-03-31' } as const;
const nextSwedishYear = { start: '2027-04-01', end: '2028-03-31' } as const;
const germanYear = { start: '2026-01-01', end: '2026-12-31' } as const;
const nextGermanYear = { start: '2027-01-01', end: '2027-12-31' } as const;

const whole = (firstDay: IsoDate, lastDay: IsoDate = firstDay): LeaveSpan => ({
  firstDay,
  firstPart: 'morning',
  lastDay,
  lastPart: 'afternoon',
});
const leave = (
  type: CountedLeave['type'],
  span: LeaveSpan,
  status: CountedLeave['status'] = 'approved',
): CountedLeave => ({ type, status, ...span });
const terms = (change: Partial<BalanceTerms> = {}): BalanceTerms => ({
  yearly: 50,
  startDate: null,
  adjustments: {},
  leave: [],
  ...change,
});

/** Monday 15 to Friday 26 June 2026 is 9 working days in Sweden: Midsummer Eve is off. */
const june = whole('2026-06-15', '2026-06-26');

describe('a leave year’s balance', () => {
  it('starts with the year’s days, and nothing else', () => {
    expect(balanceIn(swedishYear, terms(), se)).toEqual({
      year: swedishYear,
      entitled: 50,
      adjustment: 0,
      approved: 0,
      pending: 0,
      left: 50,
    });
  });

  it('is the year’s days and the adjustment, less approved vacation (25 + 3 − 9 = 19)', () => {
    const given = terms({
      adjustments: { '2026-04-01': 6, '2027-04-01': 40 },
      leave: [leave('vacation', june)],
    });
    expect(balanceIn(swedishYear, given, se)).toMatchObject({
      entitled: 50,
      adjustment: 6,
      approved: 18,
      left: 38,
    });
  });

  it('counts requests that wait beside it, and takes nothing off for them', () => {
    const given = terms({ leave: [leave('vacation', june, 'pending')] });
    expect(balanceIn(swedishYear, given, se)).toMatchObject({ approved: 0, pending: 18, left: 50 });
  });

  it.each(['rejected', 'cancelled'] as const)('leaves out %s vacation', (status) => {
    const given = terms({ leave: [leave('vacation', june, status)] });
    expect(balanceIn(swedishYear, given, se)).toMatchObject({ approved: 0, pending: 0, left: 50 });
  });

  it.each(['special', 'unpaid', 'sick'] as const)('takes nothing for %s leave', (type) => {
    const given = terms({ leave: [leave(type, june)] });
    expect(balanceIn(swedishYear, given, se)).toMatchObject({ approved: 0, pending: 0, left: 50 });
  });

  it('counts half days as half', () => {
    const morning: LeaveSpan = { ...whole('2026-06-15'), lastPart: 'morning' };
    const given = terms({ leave: [leave('vacation', morning)] });
    expect(balanceIn(swedishYear, given, se)).toMatchObject({ approved: 1, left: 49 });
  });

  it('can go below nothing', () => {
    const given = terms({ yearly: 10, leave: [leave('vacation', june)] });
    expect(balanceIn(swedishYear, given, se).left).toBe(-8);
  });
});

describe('ill during vacation (§5.3)', () => {
  // Wednesday 17 to Monday 22 June: three working days, with Midsummer Eve and a weekend in it.
  const sick = whole('2026-06-17', '2026-06-22');

  it('gives those working days back', () => {
    const given = terms({ leave: [leave('vacation', june), leave('sick', sick)] });
    expect(balanceIn(swedishYear, given, se)).toMatchObject({ approved: 12, left: 38 });
  });

  it('gives them back from a request that waits, too', () => {
    const given = terms({ leave: [leave('vacation', june, 'pending'), leave('sick', sick)] });
    expect(balanceIn(swedishYear, given, se)).toMatchObject({ approved: 0, pending: 12 });
  });

  it('gives nothing back for a sick report that was cancelled', () => {
    const given = terms({ leave: [leave('vacation', june), leave('sick', sick, 'cancelled')] });
    expect(balanceIn(swedishYear, given, se).approved).toBe(18);
  });

  it('gives back no more than the vacation took that day', () => {
    const untilMidday: LeaveSpan = {
      ...whole('2026-06-15', '2026-06-17'),
      lastPart: 'morning',
    };
    const given = terms({
      leave: [leave('vacation', untilMidday), leave('sick', whole('2026-06-17', '2026-06-18'))],
    });
    expect(balanceIn(swedishYear, given, se).approved).toBe(4);
  });
});

describe('leave across two leave years', () => {
  it('is split at the end of March in Sweden', () => {
    // Easter 2027 is 28 March, so Friday 26 and Monday 29 are off: 6 days before 1 April, 7 after.
    const given = terms({ leave: [leave('vacation', whole('2027-03-22', '2027-04-09'))] });
    expect(balanceIn(swedishYear, given, se).approved).toBe(12);
    expect(balanceIn(nextSwedishYear, given, se).approved).toBe(14);
  });

  it('is split at the new year in Germany', () => {
    // 13 working days in Berlin: 8 before the new year and 5 after New Year’s Day.
    const given = terms({ leave: [leave('vacation', whole('2026-12-21', '2027-01-08'))] });
    expect(balanceIn(germanYear, given, berlin).approved).toBe(16);
    expect(balanceIn(nextGermanYear, given, berlin).approved).toBe(10);
  });
});

describe('the year a job starts in', () => {
  it.each([
    ['Sweden, from 1 September', se, swedishYear, 50, '2026-09-01', 10],
    ['Sweden, until 31 August', se, swedishYear, 50, '2026-08-31', 50],
    ['Germany, from 1 July', berlin, germanYear, 40, '2026-07-01', 20],
    ['Germany, until 30 June', berlin, germanYear, 40, '2026-06-30', 40],
    ['the year after', berlin, nextGermanYear, 40, '2026-07-01', 40],
    ['the year before', berlin, germanYear, 40, '2027-01-01', 0],
  ] as const)('%s', (_, company, year, yearly, startDate, entitled) => {
    const given = terms({ yearly, startDate });
    expect(balanceIn(year, given, company)).toMatchObject({ entitled, left: entitled });
  });
});

describe('the leave years the app counts', () => {
  const starts = (years: ReturnType<typeof leaveYears>) => years.map((year) => year.start);

  it('are the two before this one, this one and the next', () => {
    expect(starts(leaveYears('SE', '2026-12-22', null))).toEqual([
      '2024-04-01',
      '2025-04-01',
      '2026-04-01',
      '2027-04-01',
    ]);
    expect(leaveYears('DE', '2026-12-22', null).map(yearNumber)).toEqual([2024, 2025, 2026, 2027]);
  });

  it('leave out those before the job started', () => {
    expect(starts(leaveYears('SE', '2026-12-22', '2026-03-31'))).toEqual([
      '2025-04-01',
      '2026-04-01',
      '2027-04-01',
    ]);
    expect(starts(leaveYears('SE', '2026-12-22', '2026-04-01'))).toEqual([
      '2026-04-01',
      '2027-04-01',
    ]);
  });

  it('always have this one and the next, also before the job starts', () => {
    expect(leaveYears('DE', '2026-12-22', '2029-01-01').map(yearNumber)).toEqual([2026, 2027]);
  });
});

describe('what’s left once a vacation is approved', () => {
  const given = terms({
    adjustments: { '2027-04-01': 2 },
    leave: [
      leave('vacation', june),
      leave('vacation', whole('2026-10-05', '2026-10-09'), 'pending'),
    ],
  });
  const balances = [swedishYear, nextSwedishYear].map((year) => balanceIn(year, given, se));

  it('is each leave year’s days less what it takes there', () => {
    // October's five days wait beside this one.
    expect(leftAfter(whole('2027-03-22', '2027-04-09'), balances, se)).toEqual([
      { year: swedishYear, left: 20, waiting: 10 },
      { year: nextSwedishYear, left: 38, waiting: 0 },
    ]);
  });

  it('leaves out a year it takes nothing from', () => {
    expect(leftAfter(whole('2026-08-03', '2026-08-04'), balances, se)).toEqual([
      { year: swedishYear, left: 28, waiting: 10 },
    ]);
    expect(leftAfter(whole('2026-08-01', '2026-08-02'), balances, se)).toEqual([]);
  });

  it('doesn’t count the request itself among those that wait', () => {
    const october = whole('2026-10-05', '2026-10-09');
    expect(leftAfter(october, balances, se, { isWaiting: true })).toEqual([
      { year: swedishYear, left: 22, waiting: 0 },
    ]);
  });

  it('gives back the days someone was ill', () => {
    const sick = [whole('2026-08-04')];
    expect(leftAfter(whole('2026-08-03', '2026-08-05'), balances, se, { sick })).toEqual([
      { year: swedishYear, left: 28, waiting: 10 },
    ]);
  });
});
