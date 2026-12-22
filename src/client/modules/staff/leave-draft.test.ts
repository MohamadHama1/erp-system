import { describe, expect, it } from 'vitest';
import { balanceIn, leaveYears, type CountedLeave } from '../../../shared/staff/balance.ts';
import type { LeaveContext, LeaveFormContext } from '../../../shared/staff/leave.ts';
import {
  costOf,
  emptyDraft,
  hasHalfDay,
  isOneDay,
  leaveBodyOf,
  leftOf,
  windowOf,
  withFirstDay,
  type LeaveDraft,
} from './leave-draft.ts';

/** A Monday in the Swedish leave year 1 April 2026 to 31 March 2027. */
const sweden: LeaveContext = {
  country: 'SE',
  state: null,
  municipalDays: [],
  startDate: '2020-01-01',
  today: '2027-01-11',
};
const draft = (change: Partial<LeaveDraft> = {}): LeaveDraft => ({
  ...emptyDraft('vacation'),
  firstDay: '2027-02-08',
  lastDay: '2027-02-12',
  ...change,
});
const bodyOf = (change: Partial<LeaveDraft> = {}, context = sweden) => {
  const result = leaveBodyOf(draft(change), context);
  return 'body' in result ? result.body : result.wrong;
};

describe('the last day', () => {
  it('follows the first until it’s a later day of its own', () => {
    const chosen = withFirstDay(emptyDraft('vacation'), '2027-02-08');
    expect(chosen.lastDay).toBe('2027-02-08');
    expect(withFirstDay(chosen, '2027-02-10').lastDay).toBe('2027-02-10');
    expect(withFirstDay({ ...chosen, lastDay: '2027-02-12' }, '2027-02-10').lastDay).toBe(
      '2027-02-12',
    );
  });

  it('makes it one day only once there is a day', () => {
    expect(isOneDay(emptyDraft('vacation'))).toBe(false);
    expect(isOneDay(draft({ lastDay: '2027-02-08' }))).toBe(true);
    expect(isOneDay(draft())).toBe(false);
  });
});

describe('the body', () => {
  it('sends whole days as morning to afternoon', () => {
    expect(bodyOf({ comment: '  To the mountains ' })).toEqual({
      type: 'vacation',
      firstDay: '2027-02-08',
      firstPart: 'morning',
      lastDay: '2027-02-12',
      lastPart: 'afternoon',
      comment: 'To the mountains',
    });
  });

  it('starts and ends at midday', () => {
    expect(bodyOf({ first: 'afternoon', last: 'morning' })).toMatchObject({
      firstPart: 'afternoon',
      lastPart: 'morning',
      comment: null,
    });
  });

  it.each([
    ['whole', 'morning', 'afternoon'],
    ['morning', 'morning', 'morning'],
    ['afternoon', 'afternoon', 'afternoon'],
  ] as const)('has one day as %s, whatever was chosen for two', (single, firstPart, lastPart) => {
    const one = { lastDay: '2027-02-08', single, first: 'afternoon', last: 'morning' } as const;
    expect(bodyOf(one)).toMatchObject({ firstPart, lastPart });
  });

  it('sends nothing but the dates for sick leave, whatever was typed before', () => {
    const sick = {
      type: 'sick',
      firstDay: '2027-01-11',
      lastDay: '2027-01-12',
      comment: 'A cold',
      first: 'afternoon',
    } as const;
    expect(bodyOf(sick)).toEqual({ type: 'sick', firstDay: '2027-01-11', lastDay: '2027-01-12' });
    expect(hasHalfDay(draft(sick))).toBe(false);
  });

  it('names the field that’s wrong', () => {
    expect(bodyOf({ firstDay: '', lastDay: '' })).toEqual({
      firstDay: expect.any(String) as string,
      lastDay: expect.any(String) as string,
    });
    expect(bodyOf({ lastDay: '2027-02-05' })).toEqual({ lastDay: 'before-first' });
    expect(bodyOf({ firstDay: '2027-02-13', lastDay: '2027-02-14' })).toEqual({
      firstDay: 'no-working-day',
    });
    expect(bodyOf({ comment: 'a'.repeat(301) })).toHaveProperty('comment');
  });
});

describe('the days the fields offer', () => {
  it('goes from the oldest leave year the app keeps to the end of the next', () => {
    expect(windowOf('vacation', sweden)).toEqual({
      firstDay: { min: '2024-04-01', max: '2028-03-31' },
      lastDay: { min: '2024-04-01', max: '2028-03-31' },
    });
  });

  it('starts at the person’s first day when that’s later', () => {
    const started = { ...sweden, startDate: '2026-09-01' };
    expect(windowOf('vacation', started).firstDay.min).toBe('2026-09-01');
    expect(windowOf('vacation', { ...sweden, startDate: null }).firstDay.min).toBe('2024-04-01');
  });

  it('lets sick leave start up to 14 days ago, until tomorrow, and end later', () => {
    expect(windowOf('sick', sweden)).toEqual({
      firstDay: { min: '2026-12-28', max: '2027-01-12' },
      lastDay: { min: '2026-12-28', max: '2028-03-31' },
    });
  });
});

describe('the live count', () => {
  it('counts working half days, and names the holidays it leaves out', () => {
    expect(costOf(draft(), sweden)).toEqual({ halfDays: 10, holidays: [] });
    expect(costOf(draft({ first: 'afternoon' }), sweden)?.halfDays).toBe(9);
    // Good Friday and Easter Monday 2027.
    const easter = costOf(draft({ firstDay: '2027-03-22', lastDay: '2027-03-30' }), sweden);
    expect(easter?.halfDays).toBe(10);
    expect(easter?.holidays.map(({ date }) => date)).toEqual(['2027-03-26', '2027-03-29']);
  });

  it('says nothing while the days don’t make sense, or a year is half typed', () => {
    expect(costOf(emptyDraft('vacation'), sweden)).toBeUndefined();
    expect(costOf(draft({ lastDay: '2027-02-05' }), sweden)).toBeUndefined();
    expect(costOf(draft({ firstDay: '0002-02-08' }), sweden)).toBeUndefined();
    expect(costOf(draft({ lastDay: '20270-02-08' }), sweden)).toBeUndefined();
  });
});

describe('what a vacation leaves', () => {
  /** 25 days a year, with a week approved in January and one that waits in April. */
  const leave: CountedLeave[] = (
    [
      ['2027-01-18', '2027-01-22', 'approved'],
      ['2027-04-19', '2027-04-23', 'pending'],
    ] as const
  ).map(([firstDay, lastDay, status]) => ({
    type: 'vacation',
    status,
    firstDay,
    firstPart: 'morning',
    lastDay,
    lastPart: 'afternoon',
  }));
  const terms = { yearly: 50, startDate: null, adjustments: {}, leave };
  const context: LeaveFormContext = {
    ...sweden,
    manager: 'Johan Ek',
    sick: [],
    balances: leaveYears('SE', sweden.today, null).map((year) => balanceIn(year, terms, sweden)),
  };
  const left = (change: Partial<LeaveDraft> = {}) =>
    leftOf(draft(change), context).map(({ year, ...rest }) => [year.start, rest]);

  it('is counted while the days are chosen', () => {
    expect(left()).toEqual([['2026-04-01', { left: 30, waiting: 0 }]]);
    expect(left({ single: 'morning', lastDay: '2027-02-08' })).toEqual([
      ['2026-04-01', { left: 39, waiting: 0 }],
    ]);
  });

  it('is told for both leave years when it crosses into the next', () => {
    // Easter is 26 to 29 March 2027: three working days before 1 April, two after.
    expect(left({ firstDay: '2027-03-25', lastDay: '2027-04-02' })).toEqual([
      ['2026-04-01', { left: 34, waiting: 0 }],
      ['2027-04-01', { left: 46, waiting: 10 }],
    ]);
  });

  it('is nothing for other leave, or before the days make sense', () => {
    for (const type of ['special', 'unpaid', 'sick'] as const) expect(left({ type })).toEqual([]);
    expect(left({ lastDay: '' })).toEqual([]);
    // A weekend takes no days.
    expect(left({ firstDay: '2027-02-13', lastDay: '2027-02-14' })).toEqual([]);
  });
});
