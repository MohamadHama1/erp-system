// The work details form's own logic (SPEC-staff §3, T34): leave as people type it, what's wrong
// before anything is sent, and who can be chosen as someone's manager.
import { describe, expect, it } from 'vitest';
import type { StaffProfile } from '../../../shared/staff/profile.ts';
import {
  bodyOf,
  byName,
  daysText,
  draftCodes,
  draftOf,
  halfDaysFrom,
  managersFor,
  sameDraft,
} from './draft.ts';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
function person(n: number, name: string, more: Partial<StaffProfile> = {}): StaffProfile {
  return {
    id: id(n),
    userId: id(n),
    name,
    email: `${n}@nordvik-lund.example`,
    role: 'employee',
    status: 'active',
    phone: null,
    position: null,
    startDate: null,
    leaveHalfDays: 50,
    manager: null,
    updatedAt: null,
    ...more,
  };
}
const layla = person(1, 'Layla Haddad', {
  phone: '070-174 06 05',
  position: 'Projektkoordinator',
  startDate: '2023-01-09',
  leaveHalfDays: 55,
  manager: { id: id(2), name: 'Johan Ek' },
  updatedAt: '2026-12-22T09:00:00.000Z',
});

describe('leave in days', () => {
  it('is written as the reader writes numbers', () => {
    expect(daysText(50, 'en')).toBe('25');
    expect(daysText(55, 'en')).toBe('27.5');
    expect(daysText(55, 'sv')).toBe('27,5');
  });

  it.each([
    ['25', 50],
    [' 25 ', 50],
    ['27.5', 55],
    ['27,5', 55],
    ['27,50', 55],
    ['25,0', 50],
    ['٢٧٫٥', 55],
    ['۲۵', 50],
    ['0', 0],
  ])('reads %s as %i half days', (typed, halfDays) => {
    expect(halfDaysFrom(typed)).toBe(halfDays);
  });

  it.each(['', 'many', '25.3', '-5', '25 days', '1000', '2,5,0', '.5'])('refuses %s', (typed) => {
    expect(halfDaysFrom(typed)).toBeUndefined();
  });

  it('comes back as it was, in every language', () => {
    for (const language of ['en', 'sv', 'de', 'ar']) {
      for (const halfDays of [40, 41, 55, 120]) {
        expect(halfDaysFrom(daysText(halfDays, language))).toBe(halfDays);
      }
    }
  });
});

describe('the form', () => {
  it('sends back what it was opened with', () => {
    expect(bodyOf(draftOf(layla, 'sv'), layla.updatedAt, 'SE')).toEqual({
      body: {
        phone: '070-174 06 05',
        position: 'Projektkoordinator',
        startDate: '2023-01-09',
        leaveHalfDays: 55,
        managerId: id(2),
        updatedAt: layla.updatedAt,
      },
    });
    const empty = person(3, 'Omar Haddadi');
    expect(bodyOf(draftOf(empty, 'en'), null, 'SE')).toMatchObject({
      body: { startDate: null, managerId: null, updatedAt: null, leaveHalfDays: 50 },
    });
  });

  it('says what’s wrong with each field', () => {
    const wrong = {
      position: 'x'.repeat(101),
      phone: 'call me',
      startDate: '1024-03-01',
      leaveDays: '25.3',
      managerId: '',
    };
    expect(bodyOf(wrong, null, 'SE')).toEqual({
      wrong: { position: 'too_big', phone: 'format', startDate: 'range', leaveDays: 'format' },
    });
  });

  it('knows the country’s minimum and the most there can be', () => {
    const with_ = (leaveDays: string) => ({ ...draftOf(layla, 'en'), leaveDays });
    expect(bodyOf(with_('24.5'), null, 'SE')).toEqual({ wrong: { leaveDays: 'below-minimum' } });
    expect(bodyOf(with_('24.5'), null, 'DE')).toMatchObject({ body: { leaveHalfDays: 49 } });
    expect(bodyOf(with_('0'), null, 'DE')).toEqual({ wrong: { leaveDays: 'below-minimum' } });
    expect(bodyOf(with_('60.5'), null, 'SE')).toEqual({ wrong: { leaveDays: 'too_big' } });
  });

  it('puts the server’s answer on the same fields', () => {
    expect(draftCodes({ leaveHalfDays: 'below-minimum', managerId: 'not-a-manager' })).toEqual({
      leaveDays: 'below-minimum',
      managerId: 'not-a-manager',
    });
  });

  it('knows whether anything changed', () => {
    const draft = draftOf(layla, 'en');
    expect(sameDraft(draft, { ...draft })).toBe(true);
    expect(sameDraft(draft, { ...draft, managerId: '' })).toBe(false);
  });
});

describe('people', () => {
  const astrid = person(4, 'Astrid Lindqvist', { role: 'owner' });
  const johan = person(2, 'Johan Ek', { role: 'manager' });
  const asa = person(5, 'Åsa Öberg', { role: 'manager' });
  const bo = person(6, 'Bo Lindqvist', { role: 'owner', status: 'disabled' });
  const everyone = [layla, bo, asa, johan, astrid];

  it('are in the reader’s alphabetical order, with switched-off accounts last', () => {
    const names = (language: string) => byName(everyone, language).map((one) => one.name);
    const swedish = ['Astrid Lindqvist', 'Johan Ek', 'Layla Haddad', 'Åsa Öberg', 'Bo Lindqvist'];
    expect(names('sv')).toEqual(swedish);
    expect(names('en')[0]).toBe('Åsa Öberg');
  });

  it('can only be managed by those above them who can sign in', () => {
    const namesFor = (one: StaffProfile) =>
      managersFor(one, everyone, 'sv').map((manager) => manager.name);
    expect(namesFor(layla)).toEqual(['Astrid Lindqvist', 'Johan Ek', 'Åsa Öberg']);
    expect(namesFor(johan)).toEqual(['Astrid Lindqvist']);
    expect(namesFor(astrid)).toEqual([]);
  });
});
