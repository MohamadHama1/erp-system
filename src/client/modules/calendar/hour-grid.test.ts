import { describe, expect, it } from 'vitest';
import type { CalendarAppointment } from '../../../shared/calendar/appointment.ts';
import { agendaOf } from './calendar-view.ts';
import {
  awaySpan,
  gridOf,
  hoursOf,
  minutesInto,
  slotAt,
  usualHours,
  type Hours,
} from './hour-grid.ts';

const day = '2027-01-12';
const appointment = (id: string, from: string, to: string): CalendarAppointment => ({
  id,
  title: id,
  from: from.includes('T') ? from : `${day}T${from}`,
  to: to.includes('T') ? to : `${day}T${to}`,
  place: null,
  customer: null,
  people: [],
});
const daysWith = (appointments: CalendarAppointment[], first = day, last = day) =>
  agendaOf(
    { first: first as typeof day, last: last as typeof day },
    { today: day, timeZone: 'Europe/Stockholm', holidays: [], absences: [], appointments },
  );
const gridWith = (
  appointments: CalendarAppointment[],
  { lanes = 10, hours }: { lanes?: number; hours?: Hours } = {},
) => {
  const [only] = daysWith(appointments);
  if (only === undefined) throw new Error('one day expected');
  return gridOf(only, hours ?? hoursOf([only]), lanes);
};
/** "visit 120+60 1/2": from two hours into the grid, an hour long, in the second of two lanes. */
const drawn = (grid: ReturnType<typeof gridWith>) =>
  grid.items.map((item) => {
    const name = item.kind === 'more' ? `+${item.appointments.length}` : item.appointment.id;
    return `${name} ${item.from}+${item.length} ${item.lane}/${item.lanes}`;
  });

describe('the hours a grid shows (SPEC-calendar §7)', () => {
  it('are 07:00 to 19:00 when nothing is earlier or later', () => {
    expect(hoursOf(daysWith([]))).toEqual(usualHours);
    expect(usualHours).toEqual({ first: 7, last: 19 });
    expect(hoursOf(daysWith([appointment('a', '07:00', '19:00')]))).toEqual(usualHours);
  });

  it.each([
    ['an early one', '05:30', '06:30', { first: 5, last: 19 }],
    ['a late one', '18:30', '20:15', { first: 7, last: 21 }],
    ['one until midnight', '21:00', '2027-01-13T00:00', { first: 7, last: 24 }],
    // It's drawn half an hour high, which has to fit as well.
    ['a short one at the very end', '18:50', '18:55', { first: 7, last: 20 }],
    ['a short one before midnight', '23:50', '23:55', { first: 7, last: 24 }],
  ])('stretch for %s', (_, from, to, hours) => {
    expect(hoursOf(daysWith([appointment('a', from, to)]))).toEqual(hours);
  });

  it('are the same for every day of a week', () => {
    const days = daysWith(
      [
        appointment('early', '2027-01-11T06:00', '2027-01-11T07:00'),
        appointment('late', '2027-01-14T19:00', '2027-01-14T20:00'),
      ],
      '2027-01-11',
      '2027-01-17',
    );
    expect(hoursOf(days)).toEqual({ first: 6, last: 20 });
  });

  it('show where one over midnight starts and ends, not the whole night', () => {
    const night = appointment('night', '2027-01-12T22:00', '2027-01-13T06:00');
    expect(hoursOf(daysWith([night]))).toEqual({ first: 7, last: 23 });
    expect(hoursOf(daysWith([night], '2027-01-13', '2027-01-13'))).toEqual({ first: 5, last: 19 });
    // A fair over three days starts and ends within the usual hours.
    const fair = appointment('fair', '2027-01-11T08:00', '2027-01-13T17:00');
    expect(hoursOf(daysWith([fair], '2027-01-11', '2027-01-17'))).toEqual(usualHours);
  });
});

describe('where an appointment goes on its day', () => {
  it('is where its times are, counted from the first hour', () => {
    expect(drawn(gridWith([appointment('visit', '09:00', '10:30')]))).toEqual(['visit 120+90 0/1']);
    const hours = { first: 5, last: 24 };
    expect(drawn(gridWith([appointment('visit', '09:00', '10:30')], { hours }))).toEqual([
      'visit 240+90 0/1',
    ]);
  });

  it('is half an hour high at least, so it can be read and pressed', () => {
    expect(drawn(gridWith([appointment('call', '09:00', '09:05')]))).toEqual(['call 120+30 0/1']);
    // Upwards when midnight is in the way.
    expect(drawn(gridWith([appointment('call', '23:50', '23:55')]))).toEqual(['call 990+30 0/1']);
  });

  it('runs off the grid at midnight, and is apart when it takes the whole day', () => {
    const fair = appointment('fair', '2027-01-11T08:00', '2027-01-13T17:00');
    const days = daysWith([fair], '2027-01-11', '2027-01-13');
    const grids = days.map((one) => gridOf(one, usualHours, 3));
    expect(grids.map(drawn)).toEqual([['fair 60+660 0/1'], [], ['fair 0+600 0/1']]);
    expect(grids.map(({ allDay }) => allDay.map(({ id }) => id))).toEqual([[], ['fair'], []]);
    expect(grids.map(({ items }) => items.map((item) => item.kind === 'one' && item.part))).toEqual(
      [[{ kind: 'from', time: '08:00' }], [], [{ kind: 'until', time: '17:00' }]],
    );
  });
});

describe('appointments at the same time', () => {
  it('sit side by side, and the next one has the whole width again', () => {
    expect(
      drawn(
        gridWith([
          appointment('a', '09:00', '11:00'),
          appointment('b', '10:00', '12:00'),
          appointment('c', '12:00', '13:00'),
        ]),
      ),
    ).toEqual(['a 120+120 0/2', 'b 180+120 1/2', 'c 300+60 0/1']);
  });

  it('take a lane that’s free again, and share the width as long as one touches the next', () => {
    expect(
      drawn(
        gridWith([
          appointment('a', '09:00', '10:00'),
          appointment('b', '09:00', '12:00'),
          appointment('c', '10:00', '11:00'),
        ]),
      ),
    ).toEqual(['a 120+60 0/2', 'b 120+180 1/2', 'c 180+60 0/2']);
  });

  it('are also beside a short one that’s drawn longer than it lasts', () => {
    expect(
      drawn(
        gridWith([appointment('call', '09:00', '09:05'), appointment('visit', '09:15', '10:00')]),
      ),
    ).toEqual(['call 120+30 0/2', 'visit 135+45 1/2']);
  });

  it('never lie on each other, however they fall', () => {
    // Made up from a fixed row of numbers, so a failure is the same every time.
    let seed = 7;
    const next = (below: number) => (seed = (seed * 48_271) % 2_147_483_647) % below;
    const clock = (minutes: number) =>
      `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    for (let round = 0; round < 200; round += 1) {
      const many = Array.from({ length: 1 + next(25) }, (_, i) => {
        const from = next(1380);
        return appointment(`${i}`, clock(from), clock(Math.min(1439, from + 5 + next(240))));
      }).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
      for (const lanes of [2, 3, 30]) {
        const { items } = gridWith(many, { lanes });
        const all = items.reduce(
          (sum, item) => sum + (item.kind === 'more' ? item.appointments.length : 1),
          0,
        );
        expect(all).toBe(many.length);
        for (const [i, a] of items.entries()) {
          expect(a.lane).toBeLessThan(a.lanes);
          expect(a.lanes).toBeLessThanOrEqual(lanes);
          for (const b of items.slice(i + 1)) {
            const sameTime = a.from < b.from + b.length && b.from < a.from + a.length;
            // Beside each other: lanes of the same width, and not the same one.
            if (sameTime) expect([a.lanes, a.lane === b.lane]).toEqual([b.lanes, false]);
          }
        }
      }
    }
  });
});

describe('more of them than fit beside each other', () => {
  const crowd = [
    appointment('a', '09:00', '11:00'),
    appointment('b', '09:00', '10:00'),
    appointment('c', '09:00', '10:00'),
    appointment('d', '09:30', '10:30'),
    appointment('e', '14:00', '15:00'),
  ];

  it('are counted in the last lane, over the time they take', () => {
    expect(drawn(gridWith(crowd, { lanes: 3 }))).toEqual([
      'a 120+120 0/3',
      'b 120+60 1/3',
      '+2 120+90 2/3',
      'e 420+60 0/1',
    ]);
  });

  it('are still known, so what’s in their way can be told', () => {
    const [more] = gridWith(crowd, { lanes: 3 }).items.filter(({ kind }) => kind === 'more');
    expect(more?.kind === 'more' && more.appointments.map(({ id }) => id)).toEqual(['c', 'd']);
  });

  it('are all there with room for them', () => {
    expect(gridWith(crowd, { lanes: 4 }).items.every(({ kind }) => kind === 'one')).toBe(true);
  });

  it('are shown after all where only one is left over', () => {
    const later = [...crowd.slice(0, 4), appointment('f', '10:30', '11:30')];
    // From 10:30 the last lane has nobody but this one, so it has the lane.
    expect(drawn(gridWith(later, { lanes: 2 }))).toEqual([
      'a 120+120 0/2',
      '+3 120+90 1/2',
      'f 210+60 1/2',
    ]);
  });

  it('are counted apart when there’s time between them', () => {
    const twice = [
      appointment('long', '09:00', '15:00'),
      ...['b', 'c'].map((id) => appointment(id, '09:00', '10:00')),
      ...['d', 'e', 'f'].map((id) => appointment(id, '13:00', '14:00')),
    ];
    expect(drawn(gridWith(twice, { lanes: 2 }))).toEqual([
      'long 120+360 0/2',
      '+2 120+60 1/2',
      '+3 360+60 1/2',
    ]);
  });
});

describe('the current time', () => {
  it('is on the grid only within its hours', () => {
    expect(minutesInto(usualHours, '09:30')).toBe(150);
    expect(minutesInto(usualHours, '07:00')).toBe(0);
    expect(minutesInto(usualHours, '06:59')).toBeUndefined();
    expect(minutesInto(usualHours, '19:00')).toBeUndefined();
  });
});

describe('an empty slot', () => {
  it.each([
    [0, '07:00'],
    [0.049, '07:30'],
    [0.5, '13:00'],
    [0.99, '18:30'],
    [1, '18:30'],
    [-0.01, '07:00'],
  ])('%s of the way down is %s, on a whole or half hour', (share, time) => {
    expect(slotAt(usualHours, share)).toBe(time);
  });

  it('is within the day at its very end', () => {
    expect(slotAt({ first: 7, last: 24 }, 1)).toBe('23:30');
  });
});

describe('the part of the day someone is absent', () => {
  it('is split at midday, as leave is counted', () => {
    expect(awaySpan(usualHours, 'morning')).toEqual({ from: 0, length: 5 * 60 });
    expect(awaySpan(usualHours, 'afternoon')).toEqual({ from: 5 * 60, length: 7 * 60 });
  });

  it('goes to the ends of the grid, however far it stretches', () => {
    expect(awaySpan(usualHours, 'day')).toEqual({ from: 0, length: 12 * 60 });
    expect(awaySpan({ first: 5, last: 22 }, 'day')).toEqual({ from: 0, length: 17 * 60 });
    expect(awaySpan({ first: 5, last: 22 }, 'afternoon')).toEqual({ from: 420, length: 600 });
  });
});
