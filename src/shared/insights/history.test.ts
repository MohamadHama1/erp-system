import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../jurisdiction/types.ts';
import {
  beginningOf,
  historyQuery,
  markOf,
  maxBeginning,
  startAfter,
  startNow,
  timelinePage,
  type Place,
  type Placed,
} from './history.ts';

const zone = 'Europe/Stockholm';
const a = 'aaaaaaaa-0000-4000-8000-000000000000';
const b = 'bbbbbbbb-0000-4000-8000-000000000000';
const c = 'cccccccc-0000-4000-8000-000000000000';

/** Something with a time: a note. */
const timed = (at: string, id: string): Placed => ({
  place: { day: at.slice(0, 10) as IsoDate, timed: true, at: Date.parse(at), id },
  entry: { kind: 'note', id, at: at.slice(0, 16), text: 'x', author: null },
});
/** Something that only has a day: an invoice, with the moment its draft was started. */
const dated = (day: IsoDate, made: string, id: string): Placed => ({
  place: { day, timed: false, at: Date.parse(made), id },
  entry: { kind: 'invoice', id, day, number: id, status: 'open', paidOn: null, total: 1 },
});
const ids = (found: readonly Placed[], size = 20) =>
  timelinePage(found, size).entries.map(({ id }) => id);

describe('the order of the timeline', () => {
  it('has the newest first, wherever it comes from', () => {
    expect(
      ids([
        timed('2027-01-11T09:00:00.000Z', a),
        dated('2027-01-13', '2027-01-02T09:00:00.000Z', b),
        timed('2027-01-12T09:00:00.000Z', c),
      ]),
    ).toEqual([b, c, a]);
  });

  it('has what only has a day after everything with a time on that day', () => {
    expect(
      ids([
        dated('2027-01-13', '2027-01-13T20:00:00.000Z', a),
        timed('2027-01-13T06:00:00.000Z', b),
        timed('2027-01-13T07:00:00.000Z', c),
      ]),
    ).toEqual([c, b, a]);
  });

  it('has the one that was started last first among those of one day', () => {
    // An invoice's draft comes after the quote it's made from, and its cancellation after that.
    expect(
      ids([
        dated('2027-01-13', '2027-01-10T09:00:00.000Z', c),
        dated('2027-01-13', '2027-01-13T09:00:00.000Z', a),
        dated('2027-01-13', '2027-01-11T09:00:00.000Z', b),
      ]),
    ).toEqual([a, b, c]);
  });

  it('goes by the ID at the same moment, so it’s the same every time', () => {
    const same = [a, b, c].map((id) => timed('2027-01-13T09:00:00.000Z', id));
    expect(ids(same)).toEqual([c, b, a]);
    expect(ids(same.toReversed())).toEqual([c, b, a]);
    const sameDay = [a, b, c].map((id) => dated('2027-01-13', '2027-01-13T09:00:00.000Z', id));
    expect(ids(sameDay)).toEqual([c, b, a]);
  });
});

describe('a page of it', () => {
  const three = [a, b, c].map((id, i) => timed(`2027-01-1${i}T09:00:00.000Z`, id));

  it('says where the next one starts when there’s more', () => {
    const { entries, next } = timelinePage(three, 2);
    expect(entries.map(({ id }) => id)).toEqual([c, b]);
    expect(next).toBe(`2027-01-11.time.${Date.parse('2027-01-11T09:00:00.000Z')}.${b}`);
  });

  it('says nothing when that was all', () => {
    expect(timelinePage(three, 3).next).toBeNull();
    expect(timelinePage([], 3)).toEqual({ entries: [], next: null });
  });
});

describe('a page mark in the address', () => {
  const read = (before: string) => historyQuery.safeParse({ before });

  it.each<Place>([
    { day: '2027-01-13', timed: true, at: 1_800_000_000_123, id: a },
    { day: '2027-01-13', timed: false, at: 0, id: b },
  ])('comes back as it was: %o', (place) => {
    expect(read(markOf(place)).data?.before).toEqual(place);
  });

  it('can be left out', () => {
    expect(historyQuery.parse({})).toEqual({});
  });

  it.each([
    ['nothing', ''],
    ['a mark of another list', `1800000000123.${a}`],
    ['a day that doesn’t exist', `2027-02-30.day.0.${a}`],
    ['a day before there were any', `0001-01-01.day.0.${a}`],
    ['a day long after', `2100-01-01.day.0.${a}`],
    ['a time that’s too long', `2027-01-13.time.18000000001234.${a}`],
    ['a time below zero', `2027-01-13.time.-1.${a}`],
    ['another kind', `2027-01-13.week.0.${a}`],
    ['no ID', '2027-01-13.time.0.'],
    ['more after it', `2027-01-13.time.0.${a}'--`],
  ])('is refused with %s', (_what, before) => {
    expect(read(before).success).toBe(false);
  });

  it('is all that’s read', () => {
    expect(historyQuery.safeParse({ role: 'owner' }).success).toBe(false);
  });
});

describe('where each source goes on', () => {
  const none = { at: new Date(0), id: '' };

  it('starts with everything up to now, and today’s documents', () => {
    const now = new Date('2027-01-13T23:30:00.000Z'); // the 14th in Stockholm
    expect(startNow(now, zone)).toEqual({
      moment: { at: new Date('2027-01-13T23:30:00.001Z'), id: '' },
      document: { day: '2027-01-15', ...none },
    });
  });

  it('goes on after something with a time, with that day’s documents still to come', () => {
    const at = Date.parse('2027-01-13T09:00:00.000Z');
    expect(startAfter({ day: '2027-01-13', timed: true, at, id: a }, zone)).toEqual({
      moment: { at: new Date(at), id: a },
      document: { day: '2027-01-14', ...none },
    });
  });

  it('goes on after a document with what happened before that day began at the company', () => {
    const at = Date.parse('2027-01-02T09:00:00.000Z');
    expect(startAfter({ day: '2027-07-13', timed: false, at, id: a }, zone)).toEqual({
      moment: { at: new Date('2027-07-12T22:00:00.000Z'), id: '' },
      document: { day: '2027-07-13', at: new Date(at), id: a },
    });
  });
});

describe('the beginning of a note', () => {
  it('is the whole text when it’s short, on one line', () => {
    expect(beginningOf('Call before ten.')).toBe('Call before ten.');
    expect(beginningOf('Wants a quote.\n\n  Two\tcoats.\n')).toBe('Wants a quote. Two coats.');
    expect(beginningOf('x'.repeat(maxBeginning))).toBe('x'.repeat(maxBeginning));
  });

  it('ends after a whole word when it’s long', () => {
    const cut = beginningOf('measure twice '.repeat(40));
    expect(cut.length).toBeLessThanOrEqual(maxBeginning + 1);
    expect(cut).toMatch(/(?:measure|twice)…$/);
  });

  it('cuts one long word, and never through a character', () => {
    expect(beginningOf('x'.repeat(maxBeginning + 1))).toBe(`${'x'.repeat(maxBeginning)}…`);
    const cut = beginningOf('🧰'.repeat(maxBeginning));
    expect(cut).toMatch(/^(?:🧰)+…$/u);
    expect(cut.length).toBeLessThanOrEqual(maxBeginning + 1);
  });
});
