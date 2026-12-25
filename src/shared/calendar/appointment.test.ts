import { describe, expect, it } from 'vitest';
import type { SessionRole } from '../identity/session.ts';
import {
  appointmentBody,
  appointmentSaveBody,
  calendarQuery,
  mayChange,
  type AppointmentInput,
} from './appointment.ts';

const kim = '0a0c4a52-3f3e-4c39-9d0a-3d5a3f1f0a01';
const lee = '0a0c4a52-3f3e-4c39-9d0a-3d5a3f1f0a02';

const visit: AppointmentInput = {
  title: 'Service visit',
  from: '2027-01-12T09:00',
  to: '2027-01-12T10:30',
  personIds: [kim],
  customerId: null,
  place: 'Storgatan 1',
  notes: 'Bring the ladder.\r\nRing twice.',
};
const problems = (change: object) => {
  const result = appointmentBody.safeParse({ ...visit, ...change });
  return result.success ? [] : result.error.issues.map(({ path }) => path.join('.'));
};

describe('an appointment’s fields (SPEC-calendar §3)', () => {
  it('takes a whole one, with its lines stored one way', () => {
    expect(appointmentBody.parse(visit)).toEqual({
      ...visit,
      notes: 'Bring the ladder.\nRing twice.',
      despiteConflicts: false,
    });
  });

  it('stores empty texts as nothing', () => {
    expect(appointmentBody.parse({ ...visit, place: ' ', notes: '' })).toMatchObject({
      place: null,
      notes: null,
    });
  });

  it.each([
    ['no title', { title: ' ' }, 'title'],
    ['a long title', { title: 'x'.repeat(201) }, 'title'],
    ['a title of two lines', { title: 'a\nb' }, 'title'],
    ['a long place', { place: 'x'.repeat(201) }, 'place'],
    ['long notes', { notes: 'x'.repeat(2001) }, 'notes'],
    ['nobody', { personIds: [] }, 'personIds'],
    ['someone twice', { personIds: [kim, kim] }, 'personIds'],
    [
      'twenty-one people',
      { personIds: Array.from({ length: 21 }, (_, i) => `${kim.slice(0, -2)}${10 + i}`) },
      'personIds',
    ],
    ['a person who is no ID', { personIds: ['kim'] }, 'personIds.0'],
    ['a customer who is no ID', { customerId: '1 or 1=1' }, 'customerId'],
    ['a time with a zone', { from: '2027-01-12T09:00Z' }, 'from'],
    ['a time with seconds', { from: '2027-01-12T09:00:00' }, 'from'],
    ['30 February', { to: '2027-02-30T09:00' }, 'to'],
    ['24 o’clock', { to: '2027-01-12T24:00' }, 'to'],
    ['who made it', { createdBy: lee }, ''],
    ['the company', { companyId: lee }, ''],
  ])('refuses %s', (_, change, path) => {
    expect(problems(change)).toEqual([path]);
  });

  it('saves only from a version', () => {
    expect(appointmentSaveBody.safeParse(visit).success).toBe(false);
    const saved = { ...visit, updatedAt: '2027-01-11T08:00:00.000Z', despiteConflicts: true };
    expect(appointmentSaveBody.parse(saved)).toMatchObject({ despiteConflicts: true });
  });
});

describe('which days to show (§11)', () => {
  it.each([
    [{ from: '2027-01-11', to: '2027-01-17' }, 'me'],
    [{ from: '2027-01-11', to: '2027-01-11', who: 'all' }, 'all'],
    [{ from: '2027-01-11', to: '2027-01-11', who: kim }, kim],
  ])('takes %j', (query, who) => {
    expect(calendarQuery.parse(query)).toEqual({ ...query, who });
  });

  it.each([
    ['eight days', { from: '2027-01-11', to: '2027-01-18' }],
    ['days backwards', { from: '2027-01-12', to: '2027-01-11' }],
    ['no days', {}],
    ['a year before the public holidays start', { from: '2022-12-31', to: '2022-12-31' }],
    ['a year far ahead', { from: '2100-01-01', to: '2100-01-01' }],
    ['a name', { from: '2027-01-11', to: '2027-01-11', who: 'Kim Lind' }],
    ['a search', { from: '2027-01-11', to: '2027-01-11', q: 'visit' }],
  ])('refuses %s', (_, query) => {
    expect(calendarQuery.safeParse(query).success).toBe(false);
  });
});

describe('who may change an appointment (§4)', () => {
  const alone = ['kim'];
  const shared = ['kim', 'lee'];
  const others = ['lee'];
  it.each<[SessionRole, readonly string[], boolean]>([
    ['owner', alone, true],
    ['owner', shared, true],
    ['owner', others, true],
    ['manager', alone, true],
    ['manager', shared, true],
    ['manager', others, true],
    ['employee', alone, true],
    ['employee', shared, false],
    ['employee', others, false],
    ['employee', [], false],
  ])('%s, with %j on it: %s', (role, people, expected) => {
    expect(mayChange({ userId: 'kim', role }, people)).toBe(expected);
  });
});
