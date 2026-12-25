import { describe, expect, it } from 'vitest';
import type { Appointment } from '../../../shared/calendar/appointment.ts';
import {
  bodyOfAppointment,
  checkAppointment,
  draftOfAppointment,
  formCodesOf,
  newAppointment,
  peopleChoices,
  sameAppointment,
  whoFor,
  withStart,
} from './appointment-draft.ts';

const anna = '0a0c4a52-3f3e-4c39-9d0a-3d5a3f1f0a01';
const kim = '6f1f3c1e-5a57-4a0e-8a35-0b8f6f1f7c02';
const customer = {
  id: 'c1d0a2b4-7f3e-4b6a-9c58-1e2f3a4b5c03',
  name: 'Kafé Måsen',
  archived: false,
};
const empty = newAppointment('2027-01-12', anna);
const visit = { ...empty, title: 'Service visit' };

const saved: Appointment = {
  id: '9b2e6d10-4a7c-4f0b-8e21-5c6d7e8f9a04',
  title: 'Night shift',
  from: '2027-03-27T22:00',
  to: '2027-03-28T06:00',
  minutes: 420,
  timeZone: 'Europe/Stockholm',
  people: [
    { id: anna, name: 'Anna Berg', active: true },
    { id: kim, name: 'Kim Lind', active: false },
  ],
  customer,
  place: null,
  notes: 'Bring\na ladder',
  conflicts: { items: [], more: 0 },
  createdBy: 'Anna Berg',
  updatedBy: 'Anna Berg',
  createdAt: '2027-01-12T08:00:00.000Z',
  updatedAt: '2027-01-12T08:00:00.000Z',
  canChange: true,
};

describe('the draft', () => {
  it('starts as an hour in the morning, for whoever makes it', () => {
    expect(bodyOfAppointment(visit, false)).toEqual({
      title: 'Service visit',
      from: '2027-01-12T09:00',
      to: '2027-01-12T10:00',
      personIds: [anna],
      customerId: null,
      place: '',
      notes: '',
      despiteConflicts: false,
    });
    expect(checkAppointment(visit)).toBeUndefined();
  });

  it('takes an appointment and gives it back', () => {
    const draft = draftOfAppointment(saved);
    expect(bodyOfAppointment(draft, true)).toMatchObject({
      from: saved.from,
      to: saved.to,
      personIds: [anna, kim],
      customerId: customer.id,
      place: '',
      notes: saved.notes,
      despiteConflicts: true,
    });
  });

  it('knows when nothing has changed', () => {
    const draft = draftOfAppointment(saved);
    expect(sameAppointment(draft, { ...draft, personIds: [kim, anna] })).toBe(true);
    for (const change of [
      { title: 'Day shift' },
      { toTime: '07:00' },
      { personIds: [anna] },
      { personIds: [anna, customer.id] },
      { customer: null },
      { typedCustomer: 'Kaf' },
      { notes: '' },
    ]) {
      expect(sameAppointment(draft, { ...draft, ...change })).toBe(false);
    }
  });
});

describe('another start', () => {
  const at = (draft: ReturnType<typeof withStart>) =>
    `${draft.fromDay} ${draft.fromTime} – ${draft.toDay} ${draft.toTime}`;

  it('keeps how long it lasts', () => {
    expect(at(withStart(visit, { fromTime: '13:30' }))).toBe('2027-01-12 13:30 – 2027-01-12 14:30');
    expect(at(withStart(visit, { fromDay: '2027-02-01' }))).toBe(
      '2027-02-01 09:00 – 2027-02-01 10:00',
    );
    expect(at(withStart(visit, { fromTime: '23:30' }))).toBe('2027-01-12 23:30 – 2027-01-13 00:30');
  });

  it('is for the person it was asked for, when they can be chosen, or for oneself', () => {
    const active = { id: 'p-kim', name: 'Kim Berg', active: true };
    const off = { id: 'p-max', name: 'Max Falk', active: false };
    const choices = { people: [active, off], you: anna };
    expect(whoFor(choices, active.id)).toBe(active.id);
    for (const other of [off.id, 'p-nobody', '', null]) expect(whoFor(choices, other)).toBe(anna);
  });

  it('is the one a new one was asked for with, for an hour, or in the morning', () => {
    const day = '2027-01-12';
    expect(at(newAppointment(day, anna))).toBe('2027-01-12 09:00 – 2027-01-12 10:00');
    expect(at(newAppointment(day, anna, '15:30'))).toBe('2027-01-12 15:30 – 2027-01-12 16:30');
    // The last empty half hour of a day that shows until midnight.
    expect(at(newAppointment(day, anna, '23:30'))).toBe('2027-01-12 23:30 – 2027-01-13 00:30');
  });

  it('leaves the end alone while the start isn’t complete, and then only moves one before it', () => {
    const without = withStart(visit, { fromTime: '' });
    expect(at(without)).toBe('2027-01-12  – 2027-01-12 10:00');
    expect(at(withStart(without, { fromTime: '08:00' }))).toBe(
      '2027-01-12 08:00 – 2027-01-12 10:00',
    );
    expect(at(withStart(without, { fromTime: '11:00' }))).toBe(
      '2027-01-12 11:00 – 2027-01-12 12:00',
    );
  });
});

describe('what’s wrong, by field', () => {
  const wrong = (change: Partial<typeof visit>) => {
    const draft = { ...visit, ...change };
    return formCodesOf(checkAppointment(draft) ?? {}, draft);
  };

  it.each([
    [{ title: ' ' }, 'title'],
    [{ fromDay: '' }, 'fromDay'],
    [{ fromTime: '' }, 'fromTime'],
    [{ toDay: '' }, 'toDay'],
    [{ toTime: '' }, 'toTime'],
    [{ personIds: [] }, 'personIds'],
    [{ typedCustomer: 'Kaf' }, 'customerId'],
    [{ notes: 'x'.repeat(2001) }, 'notes'],
  ] as const)('%o', (change, field) => {
    expect(Object.keys(wrong(change) ?? {})).toEqual([field]);
  });

  it('puts what the server says about a time where it can be changed', () => {
    expect(formCodesOf({ from: 'skipped' }, visit)).toEqual({ fromTime: 'skipped' });
    expect(formCodesOf({ to: 'too_short' }, visit)).toEqual({ toTime: 'too_short' });
    expect(formCodesOf({ to: 'too_long' }, visit)).toEqual({ toDay: 'too_long' });
    expect(formCodesOf({ from: 'too_early' }, visit)).toEqual({ fromDay: 'too_early' });
  });

  it('says so when it’s about none of the fields', () => {
    expect(formCodesOf({ form: 'unrecognized_keys' }, visit)).toBeUndefined();
  });
});

it('offers everyone active, and whoever is on it already', () => {
  const people = [
    { id: anna, name: 'Örjan Ek', active: true },
    { id: kim, name: 'Kim Lind', active: false },
    { id: customer.id, name: 'Zlatan Ek', active: true },
  ];
  const names = (on: typeof people) => peopleChoices(people, on, 'sv').map(({ name }) => name);
  expect(names([])).toEqual(['Zlatan Ek', 'Örjan Ek']);
  expect(names(people.slice(0, 2))).toEqual(['Kim Lind', 'Zlatan Ek', 'Örjan Ek']);
});
