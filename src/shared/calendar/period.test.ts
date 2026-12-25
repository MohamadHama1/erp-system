import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../jurisdiction/types.ts';
import { halfDaysOf, longestMs, overlapping, readPeriod } from './period.ts';

const zone = 'Europe/Stockholm';
const today: IsoDate = '2027-01-12';
const read = (from: string, to: string, on = today) => readPeriod({ from, to }, zone, on);

describe('the time of an appointment (SPEC-calendar §3, §5)', () => {
  it('becomes two moments', () => {
    expect(read('2027-01-12T09:00', '2027-01-12T10:30')).toEqual({
      startsAt: new Date('2027-01-12T08:00:00Z'),
      endsAt: new Date('2027-01-12T09:30:00Z'),
    });
  });

  it.each([
    ['five minutes', '2027-01-12T09:00', '2027-01-12T09:05'],
    ['past midnight', '2027-01-12T22:00', '2027-01-13T06:00'],
    ['fourteen days', '2027-01-12T09:00', '2027-01-26T09:00'],
    ['fourteen days over the end of summer time', '2027-10-25T09:00', '2027-11-08T09:00'],
    ['from two years ago', '2025-01-12T00:00', '2025-01-12T01:00'],
    ['until five years from now', '2032-01-12T22:00', '2032-01-12T23:00'],
    // An hour by the clock, and two in fact.
    ['over the hour that comes twice', '2027-10-31T02:00', '2027-10-31T03:00'],
  ])('can be %s', (_, from, to) => {
    expect(read(from, to)).toHaveProperty('startsAt');
  });

  it.each([
    ['too short', '2027-01-12T09:00', '2027-01-12T09:04', 'to', 'too_short'],
    ['nothing', '2027-01-12T09:00', '2027-01-12T09:00', 'to', 'too_short'],
    ['backwards', '2027-01-12T09:00', '2027-01-12T08:00', 'to', 'too_short'],
    // 01:59 to 03:00 on the clock is one minute that night.
    ['too short in fact', '2027-03-28T01:59', '2027-03-28T03:00', 'to', 'too_short'],
    ['too long', '2027-01-12T09:00', '2027-01-26T09:01', 'to', 'too_long'],
    ['too long ago', '2025-01-11T23:00', '2025-01-12T01:00', 'from', 'too_early'],
    ['too far ahead', '2032-01-12T23:00', '2032-01-13T00:00', 'to', 'too_late'],
    ['from a time the clocks skip', '2027-03-28T02:30', '2027-03-28T04:00', 'from', 'skipped'],
    ['to a time the clocks skip', '2027-03-28T01:00', '2027-03-28T02:30', 'to', 'skipped'],
  ])('can’t be %s', (_, from, to, field, reason) => {
    expect(read(from, to)).toEqual({ field, reason });
  });

  it('is never longer than the search for overlaps looks back', () => {
    for (const [from, to] of [
      ['2027-01-12T09:00', '2027-01-26T09:00'],
      ['2027-10-20T09:00', '2027-11-03T09:00'],
      ['2027-10-31T02:30', '2027-11-14T02:30'],
    ] as const) {
      const period = read(from, to);
      if (!('startsAt' in period)) throw new Error('a period expected');
      expect(period.endsAt.getTime() - period.startsAt.getTime()).toBeLessThanOrEqual(longestMs);
    }
  });
});

describe('two things at once (§6)', () => {
  const at = (from: string, to: string) => ({ from, to });
  it.each([
    ['the same time', at('09:00', '10:00'), at('09:00', '10:00'), true],
    ['one inside the other', at('09:00', '12:00'), at('10:00', '11:00'), true],
    ['a minute in common', at('09:00', '10:01'), at('10:00', '11:00'), true],
    ['one that starts when the other ends', at('09:00', '10:00'), at('10:00', '11:00'), false],
    ['far apart', at('09:00', '10:00'), at('14:00', '15:00'), false],
  ])('%s', (_, a, b, expected) => {
    expect(overlapping(a, b)).toBe(expected);
    expect(overlapping(b, a)).toBe(expected);
  });
});

describe('the half days an appointment touches, for who is away (§6)', () => {
  it.each([
    ['a morning', '2027-01-12T09:00', '2027-01-12T10:00', '12 morning to 12 morning'],
    ['until midday', '2027-01-12T09:00', '2027-01-12T12:00', '12 morning to 12 morning'],
    ['past midday', '2027-01-12T09:00', '2027-01-12T12:05', '12 morning to 12 afternoon'],
    ['from midday', '2027-01-12T12:00', '2027-01-12T13:00', '12 afternoon to 12 afternoon'],
    ['until midnight', '2027-01-12T20:00', '2027-01-13T00:00', '12 afternoon to 12 afternoon'],
    ['past midnight', '2027-01-12T20:00', '2027-01-13T00:30', '12 afternoon to 13 morning'],
    ['over days', '2027-01-12T14:00', '2027-01-14T16:00', '12 afternoon to 14 afternoon'],
  ])('%s', (_, from, to, expected) => {
    const { firstDay, firstPart, lastDay, lastPart } = halfDaysOf({ from, to });
    expect(`${firstDay.slice(8)} ${firstPart} to ${lastDay.slice(8)} ${lastPart}`).toBe(expected);
  });
});
