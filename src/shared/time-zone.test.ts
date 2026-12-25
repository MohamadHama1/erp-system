import { describe, expect, it } from 'vitest';
import { getJurisdiction } from './jurisdiction/index.ts';
import { clockIn, momentAt } from './time-zone.ts';

const zones = (['SE', 'DE'] as const).map((country) => getJurisdiction(country).timeZone);

/** Every hour of March and October, when the clocks change, and noon on every other day. */
function* moments(firstYear: number, lastYear: number): Generator<Date> {
  for (let at = Date.UTC(firstYear, 0, 1); at < Date.UTC(lastYear + 1, 0, 1); at += 86_400_000) {
    const hourly = [2, 9].includes(new Date(at).getUTCMonth());
    for (const hour of hourly ? Array.from({ length: 24 }, (_, index) => index) : [12]) {
      yield new Date(at + hour * 3_600_000);
    }
  }
}

describe.each(zones)('clock time in %s (SPEC-calendar §5)', (zone) => {
  it.each([
    ['in winter', '2027-01-12T09:00', '2027-01-12T08:00:00.000Z'],
    ['in summer', '2027-06-15T09:00', '2027-06-15T07:00:00.000Z'],
    ['at midnight', '2027-06-15T00:00', '2027-06-14T22:00:00.000Z'],
    ['on New Year’s Eve', '2027-12-31T23:59', '2027-12-31T22:59:00.000Z'],
    ['on a leap day', '2028-02-29T12:30', '2028-02-29T11:30:00.000Z'],
    // The clocks go from 02:00 to 03:00 on 28 March 2027.
    ['the minute before the clocks go forward', '2027-03-28T01:59', '2027-03-28T00:59:00.000Z'],
    ['the minute after', '2027-03-28T03:00', '2027-03-28T01:00:00.000Z'],
    // And from 03:00 back to 02:00 on 31 October 2027.
    ['before the hour that comes twice', '2027-10-31T01:59', '2027-10-30T23:59:00.000Z'],
    ['after it', '2027-10-31T03:00', '2027-10-31T02:00:00.000Z'],
  ])('reads and writes a time %s', (_, clock, moment) => {
    expect(momentAt(zone, clock)?.toISOString()).toBe(moment);
    expect(clockIn(zone, new Date(moment))).toBe(clock);
  });

  it.each(['2027-03-28T02:00', '2027-03-28T02:30', '2027-03-28T02:59', '2026-03-29T02:30'])(
    'has no %s: the clocks skip that hour',
    (clock) => {
      expect(momentAt(zone, clock)).toBeUndefined();
    },
  );

  it('takes the first of a time that comes twice, still summer time', () => {
    expect(momentAt(zone, '2027-10-31T02:30')?.toISOString()).toBe('2027-10-31T00:30:00.000Z');
    // Both moments show the same time on the clock.
    expect(clockIn(zone, new Date('2027-10-31T00:30:00Z'))).toBe('2027-10-31T02:30');
    expect(clockIn(zone, new Date('2027-10-31T01:30:00Z'))).toBe('2027-10-31T02:30');
  });

  it('gets every moment of ten years back as it was, but for the second of a double one', () => {
    const shifted: string[] = [];
    for (const at of moments(2026, 2035)) {
      const back = momentAt(zone, clockIn(zone, at))?.getTime();
      if (back !== at.getTime()) shifted.push(`${(at.getTime() - (back ?? 0)) / 60_000} min`);
    }
    // Once each autumn, an hour earlier.
    expect(shifted).toEqual(Array.from({ length: 10 }, () => '60 min'));
  });

  it.each(['2027-02-30T09:00', '2027-13-01T09:00', '2027-01-12T24:00', '2027-01-12', 'soon', ''])(
    'refuses %j, which is no time at all',
    (text) => {
      expect(momentAt(zone, text)).toBeUndefined();
    },
  );
});

// A company can move between the two (SPEC-company §7), and its appointments stay where they are.
it('shows the same time in Sweden and Germany from 2020 to 2039', () => {
  const [stockholm, berlin] = zones;
  if (stockholm === undefined || berlin === undefined) throw new Error('two zones expected');
  const differ: string[] = [];
  for (const moment of moments(2020, 2039)) {
    if (clockIn(stockholm, moment) !== clockIn(berlin, moment)) differ.push(moment.toISOString());
  }
  expect(differ).toEqual([]);
});
