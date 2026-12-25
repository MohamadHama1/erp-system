import { describe, expect, it } from 'vitest';
import type {
  CalendarAppointment,
  CalendarDays,
  CalendarPerson,
  OnAppointment,
} from '../../../shared/calendar/appointment.ts';
import { agendaOf } from './calendar-view.ts';
import { seenFrom, staffOf } from './staff-view.ts';

const day = '2027-01-12';
const person = (id: string, name: string, active = true): CalendarPerson => ({ id, name, active });
const asa = person('p-asa', 'Åsa Lind');
const kim = person('p-kim', 'Kim Berg');
const zoe = person('p-zoe', 'Zoe Ek');
const gone = person('p-gone', 'Max Falk', false);
const people = [zoe, asa, gone, kim];

const on = (who: CalendarPerson, marks: Partial<OnAppointment> = {}): OnAppointment => ({
  ...who,
  doubleBooked: false,
  absent: false,
  ...marks,
});
const appointment = (
  id: string,
  who: OnAppointment[],
  from = `${day}T09:00`,
  to = `${day}T10:00`,
): CalendarAppointment => ({ id, title: id, from, to, place: null, customer: null, people: who });

function columns(found: Partial<CalendarDays>, language = 'en') {
  const [only] = agendaOf(
    { first: day, last: day },
    {
      today: day,
      timeZone: 'Europe/Stockholm',
      holidays: [],
      absences: [],
      appointments: [],
      ...found,
    },
  );
  if (only === undefined) throw new Error('one day expected');
  return staffOf(only, people, language);
}
const names = (shown: ReturnType<typeof columns>) => shown.map((one) => one.person.name);

describe('the staff view (SPEC-calendar §7)', () => {
  it('has a column for everyone who’s active, by name, with or without anything on it', () => {
    expect(names(columns({}))).toEqual(['Åsa Lind', 'Kim Berg', 'Zoe Ek']);
    expect(names(columns({}, 'sv'))).toEqual(['Kim Berg', 'Zoe Ek', 'Åsa Lind']);
    expect(columns({}).map(({ appointments }) => appointments)).toEqual([[], [], []]);
  });

  it('has an appointment in the column of each person on it, in the order of time', () => {
    const shown = columns({
      appointments: [
        appointment('night', [on(kim)], '2027-01-11T22:00', `${day}T06:00`),
        appointment('visit', [on(zoe), on(kim)]),
      ],
    });
    expect(shown.map((one) => one.appointments.map(({ appointment: { id } }) => id))).toEqual([
      [],
      ['night', 'visit'],
      ['visit'],
    ]);
    expect(shown[1]?.appointments[0]?.part).toEqual({ kind: 'until', time: '06:00' });
  });

  it('has someone who was switched off only on days they still have something', () => {
    expect(names(columns({ appointments: [appointment('visit', [on(kim)])] }))).not.toContain(
      gone.name,
    );
    const shown = columns({ appointments: [appointment('old', [on(gone)])] });
    expect(names(shown)).toEqual(['Åsa Lind', 'Kim Berg', 'Max Falk', 'Zoe Ek']);
  });

  it('says who is absent, for the day or half of it', () => {
    const shown = columns({
      absences: [
        {
          person: kim,
          firstDay: day,
          firstPart: 'afternoon',
          lastDay: day,
          lastPart: 'afternoon',
        },
        { person: zoe, firstDay: day, firstPart: 'morning', lastDay: day, lastPart: 'afternoon' },
      ],
    });
    expect(shown.map(({ away }) => away)).toEqual([undefined, 'afternoon', 'day']);
  });
});

describe('an appointment with several people', () => {
  const both = appointment('visit', [on(zoe, { absent: true }), on(kim, { doubleBooked: true })]);

  it('has everyone’s marks and names, for whoever looks at the whole day', () => {
    const { marked, named } = seenFrom(both, undefined);
    expect(marked.map(({ id }) => id)).toEqual([zoe.id, kim.id]);
    expect(named.map(({ id }) => id)).toEqual([zoe.id, kim.id]);
  });

  it('has one’s own marks and the others’ names in one person’s column', () => {
    const { marked, named } = seenFrom(both, kim.id);
    expect(marked).toEqual([on(kim, { doubleBooked: true })]);
    expect(named.map(({ id }) => id)).toEqual([zoe.id]);
  });
});
