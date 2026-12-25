import { describe, expect, it } from 'vitest';
import type { CalendarAppointment, CalendarDays } from '../../../shared/calendar/appointment.ts';
import {
  agendaOf,
  byName,
  daysBeside,
  daysOf,
  partOn,
  queryOf,
  startTimeOf,
  viewOf,
  weekOf,
} from './calendar-view.ts';

const anna = '0a0c4a52-3f3e-4c39-9d0a-3d5a3f1f0a01';
const kim = { id: '6f1f3c1e-5a57-4a0e-8a35-0b8f6f1f7c02', name: 'Kim Lind' };

describe('the address (SPEC-calendar §7)', () => {
  it.each([
    ['', { view: 'week', who: 'me' }],
    ['?day=2027-01-12', { view: 'week', day: '2027-01-12', who: 'me' }],
    ['?day=2027-01-12&who=all', { view: 'week', day: '2027-01-12', who: 'all' }],
    [`?who=${anna}`, { view: 'week', who: anna }],
    ['?view=day', { view: 'day', who: 'me' }],
    [`?view=day&day=2027-01-12&who=${anna}`, { view: 'day', day: '2027-01-12', who: anna }],
    ['?view=staff&day=2027-01-12', { view: 'staff', day: '2027-01-12', who: 'me' }],
    // Whose it was stays for the way back to a week or a day.
    ['?view=staff&who=all', { view: 'staff', who: 'all' }],
  ])('“%s” is a view, and back', (query, view) => {
    expect(viewOf(new URLSearchParams(query))).toEqual(view);
    expect(queryOf(viewOf(new URLSearchParams(query)))).toBe(query);
  });

  it('can also say that it’s a week, which is what it shows anyway', () => {
    expect(viewOf(new URLSearchParams('?view=week'))).toEqual({ view: 'week', who: 'me' });
    expect(queryOf({ view: 'week', who: 'me' })).toBe('');
  });

  it.each([
    '?day=2027-02-30',
    '?day=today',
    '?day=1999-01-01',
    '?day=2100-01-01',
    '?who=anna',
    '?view=year',
  ])('%s asks for nothing the calendar knows, so it’s one’s own week', (query) => {
    expect(viewOf(new URLSearchParams(query))).toEqual({ view: 'week', who: 'me' });
  });

  it('has a time only when it’s one, on the hour or not', () => {
    expect(startTimeOf('09:30')).toBe('09:30');
    expect(startTimeOf('23:59')).toBe('23:59');
    for (const text of [null, '', '9:30', '24:00', '09:60', '09:30:00', 'noon']) {
      expect(startTimeOf(text)).toBeUndefined();
    }
  });
});

describe('weeks', () => {
  it('run from Monday to Sunday', () => {
    expect(weekOf('2027-01-13')).toEqual({ first: '2027-01-11', last: '2027-01-17' });
    expect(daysOf('week', '2027-01-13')).toEqual(weekOf('2027-01-13'));
    expect(daysBeside('week', '2027-01-13', 1)).toBe('2027-01-18');
    expect(daysBeside('week', '2027-01-13', -1)).toBe('2027-01-04');
  });

  it('stop where the calendar does', () => {
    expect(weekOf('2023-01-01')).toEqual({ first: '2023-01-01', last: '2023-01-01' });
    expect(daysBeside('week', '2023-01-04', -1)).toBe('2023-01-01');
    expect(daysBeside('week', '2023-01-01', -1)).toBeUndefined();
    expect(weekOf('2099-12-31')).toEqual({ first: '2099-12-28', last: '2099-12-31' });
    expect(daysBeside('week', '2099-12-31', 1)).toBeUndefined();
  });
});

describe('one day', () => {
  it('has the day before and after beside it, over a month’s end too', () => {
    expect(daysOf('day', '2027-01-31')).toEqual({ first: '2027-01-31', last: '2027-01-31' });
    expect(daysBeside('day', '2027-01-31', 1)).toBe('2027-02-01');
    expect(daysBeside('day', '2027-01-31', -1)).toBe('2027-01-30');
  });

  it('stops where the calendar does', () => {
    expect(daysBeside('day', '2023-01-01', -1)).toBeUndefined();
    expect(daysBeside('day', '2099-12-31', 1)).toBeUndefined();
  });
});

describe('the part of an appointment on a day', () => {
  const fair = { from: '2027-01-12T08:00', to: '2027-01-14T17:00' };
  it.each([
    ['a visit', '2027-01-12', { from: '2027-01-12T09:00', to: '2027-01-12T10:00' }, 'times'],
    [
      'one until midnight',
      '2027-01-12',
      { from: '2027-01-12T22:00', to: '2027-01-13T00:00' },
      'times',
    ],
    ['a fair’s first day', '2027-01-12', fair, 'from'],
    ['a fair’s second day', '2027-01-13', fair, 'allDay'],
    ['a fair’s last day', '2027-01-14', fair, 'until'],
    [
      'a last day until midnight',
      '2027-01-13',
      { from: '2027-01-12T08:00', to: '2027-01-14T00:00' },
      'allDay',
    ],
  ] as const)('%s', (_, day, period, kind) => {
    expect(partOn(day, period)).toMatchObject({ kind });
  });

  it('says when it starts and ends', () => {
    expect(partOn('2027-01-12', fair)).toEqual({ kind: 'from', time: '08:00' });
    expect(partOn('2027-01-14', fair)).toEqual({ kind: 'until', time: '17:00' });
  });
});

describe('the week as a list', () => {
  const appointment = (id: string, from: string, to: string): CalendarAppointment => ({
    id,
    title: id,
    from,
    to,
    place: null,
    customer: null,
    people: [],
  });
  const found: CalendarDays = {
    today: '2027-01-06',
    timeZone: 'Europe/Stockholm',
    holidays: [{ date: '2027-01-06', name: 'Trettondedag jul' }],
    absences: [
      {
        person: kim,
        firstDay: '2027-01-05',
        firstPart: 'afternoon',
        lastDay: '2027-01-07',
        lastPart: 'morning',
      },
    ],
    appointments: [
      appointment('night', '2027-01-03T22:00', '2027-01-04T06:00'),
      appointment('visit', '2027-01-05T09:00', '2027-01-05T10:00'),
      appointment('fair', '2027-01-08T08:00', '2027-01-11T17:00'),
    ],
  };
  const days = agendaOf(weekOf('2027-01-06'), found);
  const on = (day: string) => days.find((one) => one.day === day);

  it('has every day, with or without anything on it', () => {
    expect(days.map(({ day }) => day)).toEqual([
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08',
      '2027-01-09',
      '2027-01-10',
    ]);
    expect(on('2027-01-07')?.appointments).toEqual([]);
  });

  it('has an appointment on each of its days this week', () => {
    const titles = days.map(({ appointments }) => appointments.map((one) => one.appointment.title));
    expect(titles).toEqual([['night'], ['visit'], [], [], ['fair'], ['fair'], ['fair']]);
    expect(on('2027-01-04')?.appointments[0]?.part).toEqual({ kind: 'until', time: '06:00' });
    expect(on('2027-01-10')?.appointments[0]?.part).toEqual({ kind: 'allDay' });
  });

  it('says who is away, by half days, and which days are public holidays', () => {
    expect(days.map(({ away }) => away.map(({ part }) => part))).toEqual([
      [],
      ['afternoon'],
      ['day'],
      ['morning'],
      [],
      [],
      [],
    ]);
    expect(on('2027-01-06')).toMatchObject({
      holidays: ['Trettondedag jul'],
      away: [{ id: kim.id, name: 'Kim Lind', part: 'day' }],
    });
  });

  it('keeps the days when there are too many appointments to send', () => {
    const none = agendaOf(weekOf('2027-01-06'), { ...found, appointments: null });
    expect(none).toHaveLength(7);
    expect(none.flatMap(({ appointments }) => appointments)).toEqual([]);
  });
});

it('shows one day of the staff, and steps by days', () => {
  expect(daysOf('staff', '2027-01-12')).toEqual({ first: '2027-01-12', last: '2027-01-12' });
  expect(daysBeside('staff', '2027-01-31', 1)).toBe('2027-02-01');
  expect(daysBeside('staff', '2027-01-01', -1)).toBe('2026-12-31');
});

it('sorts people as the reader’s language sorts names', () => {
  const people = ['Örjan Ek', 'Zlatan Ek', 'Anna Berg'].map((name) => ({ name }));
  const sorted = (language: string) => byName(people, language).map(({ name }) => name);
  expect(sorted('sv')).toEqual(['Anna Berg', 'Zlatan Ek', 'Örjan Ek']);
  expect(sorted('de')).toEqual(['Anna Berg', 'Örjan Ek', 'Zlatan Ek']);
});
