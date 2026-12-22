// Asking for leave and reporting sick (SPEC-staff §4, §5, §10, T35): what a request may hold, the
// days it's refused for, and how long it's kept.
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../jurisdiction/types.ts';
import {
  decisionBody,
  leaveBody,
  leaveListQuery,
  leaveProblem,
  leaveWindow,
  lastDayProblem,
  leaveDeletedOn,
  spanOf,
  type LeaveContext,
  type LeaveSend,
} from './leave.ts';

const asked = (firstDay: string, lastDay: string, more: object = {}) => ({
  type: 'vacation' as const,
  firstDay,
  firstPart: 'morning' as const,
  lastDay,
  lastPart: 'afternoon' as const,
  comment: null,
  ...more,
});
const sick = (firstDay: string, lastDay: string) => ({ type: 'sick' as const, firstDay, lastDay });
/** Tuesday 22 December 2026, in a Swedish company. */
const swedish: LeaveContext = {
  country: 'SE',
  state: null,
  municipalDays: [],
  startDate: '2024-10-01',
  today: '2026-12-22',
};
const german: LeaveContext = { ...swedish, country: 'DE', state: 'BE' };

const problem = (body: LeaveSend, context = swedish) =>
  leaveProblem(leaveBody.parse(body), context);

describe('what a request holds', () => {
  it('takes the three types that are asked for, with half days and a comment', () => {
    for (const type of ['vacation', 'special', 'unpaid'] as const) {
      expect(leaveBody.parse(asked('2027-02-01', '2027-02-05', { type })).type).toBe(type);
    }
    expect(
      leaveBody.parse(asked('2027-02-01', '2027-02-01', { comment: ' Moving house\r\n ' })),
    ).toMatchObject({ comment: 'Moving house' });
    expect(leaveBody.parse(asked('2027-02-01', '2027-02-01', { comment: '  ' }))).toMatchObject({
      comment: null,
    });
  });

  it('takes nothing but the dates of sick leave: no comment, no reason, no half days (§5.1)', () => {
    expect(leaveBody.parse(sick('2026-12-21', '2026-12-23'))).toEqual(
      sick('2026-12-21', '2026-12-23'),
    );
    for (const extra of [
      { comment: 'Flu' },
      { comment: null },
      { reason: 'Flu' },
      { firstPart: 'morning' },
    ]) {
      expect(leaveBody.safeParse({ ...sick('2026-12-21', '2026-12-23'), ...extra }).success).toBe(
        false,
      );
    }
  });

  it.each([
    ['a user, so nobody asks in someone else’s name', { userId: 'someone' }],
    ['a status', { status: 'approved' }],
    ['another type', { type: 'parental' }],
    ['a comment over 300 characters', { comment: 'a'.repeat(301) }],
    ['a comment with a control character', { comment: 'a\u0007b' }],
    ['a day that doesn’t exist', { lastDay: '2027-02-30' }],
    ['a day written another way', { firstDay: '1/2/2027' }],
    ['a part that isn’t half a day', { firstPart: 'noon' }],
  ])('refuses %s', (_, extra) => {
    expect(leaveBody.safeParse(asked('2027-02-01', '2027-02-05', extra)).success).toBe(false);
  });

  it('counts sick leave from the morning of the first day to the evening of the last', () => {
    expect(spanOf(leaveBody.parse(sick('2026-12-21', '2026-12-23')))).toEqual({
      firstDay: '2026-12-21',
      firstPart: 'morning',
      lastDay: '2026-12-23',
      lastPart: 'afternoon',
    });
  });

  it('takes a note only with a rejection', () => {
    expect(decisionBody.parse({ decision: 'approved' })).toEqual({ decision: 'approved' });
    expect(decisionBody.parse({ decision: 'rejected', note: ' ' })).toEqual({
      decision: 'rejected',
      note: null,
    });
    expect(decisionBody.safeParse({ decision: 'approved', note: 'Enjoy' }).success).toBe(false);
    expect(decisionBody.safeParse({ decision: 'cancelled', note: null }).success).toBe(false);
    expect(decisionBody.safeParse({ decision: 'rejected', note: 'a'.repeat(301) }).success).toBe(
      false,
    );
  });
});

describe('a list of leave', () => {
  it('is the person’s own, from the first page, unless it says otherwise', () => {
    expect(leaveListQuery.parse({})).toEqual({ view: 'mine', page: 1 });
    expect(leaveListQuery.parse({ view: 'team', status: 'pending', page: '3' })).toEqual({
      view: 'team',
      status: 'pending',
      page: 3,
    });
  });

  it.each([
    { view: 'all' },
    { status: 'sick' },
    { type: 'sick' },
    { page: '0' },
    { page: '1.5' },
    // Their own list is their own.
    { view: 'mine', person: '0b6e1c5e-6f0a-4c55-8c4d-2f7f4f0f9b11' },
  ])('refuses %j', (query) => {
    expect(leaveListQuery.safeParse(query).success).toBe(false);
  });
});

describe('the days a request is refused for', () => {
  it('takes a week of work', () => {
    expect(problem(asked('2027-02-01', '2027-02-05'))).toBeUndefined();
  });

  it.each([
    ['the last day before the first', asked('2027-02-05', '2027-02-01'), 'lastDay', 'before-first'],
    [
      'one day from midday until midday',
      asked('2027-02-01', '2027-02-01', { firstPart: 'afternoon', lastPart: 'morning' }),
      'lastDay',
      'before-first',
    ],
    ['a weekend', asked('2027-02-06', '2027-02-07'), 'firstDay', 'no-working-day'],
    // Julafton on a Thursday, Juldagen on the Friday, and the weekend.
    ['a holiday and a weekend', asked('2026-12-24', '2026-12-27'), 'firstDay', 'no-working-day'],
    [
      'the free half of a day before a weekend',
      asked('2027-02-06', '2027-02-08', { lastPart: 'morning' }),
      undefined,
      undefined,
    ],
    [
      'the day before the job started',
      asked('2024-09-30', '2024-10-04'),
      'firstDay',
      'before-start',
    ],
    ['the day the job started', asked('2024-10-01', '2024-10-04'), undefined, undefined],
    // This leave year ends on 31 March 2027 and the next on 31 March 2028.
    [
      'the last day of the next leave year',
      asked('2028-03-31', '2028-03-31'),
      undefined,
      undefined,
    ],
    ['the day after it', asked('2028-03-31', '2028-04-03'), 'lastDay', 'too-late'],
    ['500 years', asked('2027-02-01', '2527-02-01'), 'lastDay', 'too-late'],
  ])('%s', (_, body, field, code) => {
    expect(problem(body)).toEqual(code === undefined ? undefined : { field, code });
  });

  it('ends the next leave year with the calendar year in Germany', () => {
    expect(problem(asked('2027-12-31', '2027-12-31'), german)).toBeUndefined();
    expect(problem(asked('2027-12-31', '2028-01-03'), german)?.code).toBe('too-late');
  });

  it('goes back only as far as leave is kept', () => {
    const anyStart = { ...swedish, startDate: null };
    expect(leaveWindow('SE', '2026-12-22')).toEqual({
      earliest: '2024-04-01',
      latest: '2028-03-31',
    });
    expect(leaveWindow('SE', '2027-04-01')).toEqual({
      earliest: '2025-04-01',
      latest: '2029-03-31',
    });
    expect(leaveWindow('DE', '2026-12-22')).toEqual({
      earliest: '2024-01-01',
      latest: '2027-12-31',
    });
    expect(problem(asked('2024-04-02', '2024-04-05'), anyStart)).toBeUndefined();
    expect(problem(asked('2024-03-28', '2024-04-05'), anyStart)).toEqual({
      field: 'firstDay',
      code: 'too-early',
    });
    // Before the holidays are known: refused for its date, never an error.
    expect(problem(asked('1950-01-01', '2027-02-01'), anyStart)?.code).toBe('too-early');
  });
});

describe('sick leave', () => {
  it.each([
    ['today', '2026-12-22', undefined],
    ['14 days ago', '2026-12-08', undefined],
    ['15 days ago', '2026-12-07', 'sick-too-early'],
    ['tomorrow', '2026-12-23', undefined],
    ['the day after tomorrow', '2026-12-24', 'sick-too-late'],
  ])('starts %s', (_, firstDay, code) => {
    const lastDay = '2026-12-30';
    expect(problem(sick(firstDay, lastDay))).toEqual(
      code === undefined ? undefined : { field: 'firstDay', code },
    );
  });

  it('isn’t recorded for a weekend alone: that’s nobody’s business at work', () => {
    const monday: LeaveContext = { ...swedish, today: '2026-12-14' };
    expect(problem(sick('2026-12-12', '2026-12-13'), monday)?.code).toBe('no-working-day');
    expect(problem(sick('2026-12-12', '2026-12-14'), monday)).toBeUndefined();
  });

  it('moves its last day later or earlier, but not before its first', () => {
    const leave = leaveBody.parse(sick('2026-12-08', '2026-12-10'));
    const moved = (lastDay: IsoDate) => lastDayProblem(spanOf(leave), lastDay, swedish);
    expect(moved('2026-12-08')).toBeUndefined();
    expect(moved('2027-01-15')).toBeUndefined();
    expect(moved('2026-12-07')).toEqual({ field: 'lastDay', code: 'before-first' });
    expect(moved('2028-04-01')).toEqual({ field: 'lastDay', code: 'too-late' });
  });

  it('keeps a working day when its last day moves', () => {
    const leave = leaveBody.parse(sick('2026-12-12', '2026-12-15'));
    expect(lastDayProblem(spanOf(leave), '2026-12-13', swedish)).toEqual({
      field: 'lastDay',
      code: 'no-working-day',
    });
  });
});

describe('how long leave is kept (§10)', () => {
  it.each([
    // Two years after the leave year it ended in: 2026-04-01 to 2027-03-31 in Sweden.
    ['SE', '2026-06-26', '2029-04-01'],
    ['SE', '2027-03-31', '2029-04-01'],
    ['SE', '2027-04-01', '2030-04-01'],
    ['DE', '2026-06-26', '2029-01-01'],
    ['DE', '2027-01-01', '2030-01-01'],
  ] as const)('%s: leave that ended on %s goes on %s', (country, lastDay, expected) => {
    expect(leaveDeletedOn(lastDay, country)).toBe(expected);
  });
});
