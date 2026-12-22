// The staff profile's rules (SPEC-staff §3, T34): who can be whose manager, for every pair of roles,
// the least leave in each country, and the fields' own checks.
import { describe, expect, it } from 'vitest';
import type { SessionRole } from '../identity/session.ts';
import {
  managedRoles,
  mayManage,
  minimumLeaveHalfDays,
  needsManager,
  ownPhoneBody,
  staffProfileBody,
  type StaffProfileSave,
} from './profile.ts';

const roles = ['owner', 'manager', 'employee'] as const satisfies readonly SessionRole[];

const profile: StaffProfileSave = {
  phone: '070-174 06 05',
  position: 'Projektledare',
  startDate: '2024-03-01',
  leaveHalfDays: 50,
  managerId: null,
  updatedAt: null,
};
const codesOf = (body: object) => {
  const result = staffProfileBody.safeParse(body);
  return result.success
    ? {}
    : Object.fromEntries(
        result.error.issues.map((i): [string, string] => [String(i.path[0]), i.code]),
      );
};

describe('who can be whose manager', () => {
  it.each([
    ['owner', 'manager', true],
    ['owner', 'employee', true],
    ['owner', 'owner', false],
    ['manager', 'employee', true],
    ['manager', 'manager', false],
    ['manager', 'owner', false],
    ['employee', 'employee', false],
    ['employee', 'manager', false],
    ['employee', 'owner', false],
  ] as const)('a member with the role %s, for one with the role %s: %s', (manager, person, may) => {
    expect(mayManage({ role: manager, status: 'active' }, { role: person })).toBe(may);
    // Nobody who's switched off.
    expect(mayManage({ role: manager, status: 'disabled' }, { role: person })).toBe(false);
  });

  it('never lets two people manage each other', () => {
    for (const a of roles) {
      for (const b of roles) {
        expect(managedRoles[a].includes(b) && managedRoles[b].includes(a)).toBe(false);
      }
    }
  });
});

describe('who needs a manager', () => {
  const manager = { id: 'an-id', name: 'Johan Ek' };
  it('is every active Manager and Employee without one', () => {
    for (const role of ['manager', 'employee'] as const) {
      expect(needsManager({ role, status: 'active', manager: null })).toBe(true);
      expect(needsManager({ role, status: 'active', manager })).toBe(false);
      expect(needsManager({ role, status: 'disabled', manager: null })).toBe(false);
    }
    expect(needsManager({ role: 'owner', status: 'active', manager: null })).toBe(false);
  });
});

describe('the least leave a year', () => {
  it('is 25 days in Sweden and 20 in Germany, in half days', () => {
    expect([minimumLeaveHalfDays('SE'), minimumLeaveHalfDays('DE')]).toEqual([50, 40]);
  });
});

describe('a saved profile', () => {
  it('is kept as it was typed, tidied, with an empty text as nothing', () => {
    const parsed = staffProfileBody.parse({
      ...profile,
      phone: '  +46  70 174 06 05 ',
      position: '  ',
    });
    expect(parsed).toEqual({ ...profile, phone: '+46 70 174 06 05', position: null });
  });

  it('can be empty but for the leave days', () => {
    const bare = { ...profile, phone: null, position: null, startDate: null };
    expect(staffProfileBody.parse(bare)).toEqual(bare);
    expect(codesOf({ ...bare, leaveHalfDays: null })).toEqual({ leaveHalfDays: 'invalid_type' });
  });

  it.each([
    ['a phone number with letters', { phone: 'ring mig' }, { phone: 'custom' }],
    ['a phone number of only signs', { phone: '+-()/ -' }, { phone: 'custom' }],
    ['a position over 100 characters', { position: 'x'.repeat(101) }, { position: 'too_big' }],
    ['a line break in the position', { position: 'Montör\nChef' }, { position: 'custom' }],
    ['a day that isn’t one', { startDate: '2026-02-30' }, { startDate: 'invalid_format' }],
    ['a year typed wrong', { startDate: '0204-05-01' }, { startDate: 'custom' }],
    ['a year far ahead', { startDate: '2204-05-01' }, { startDate: 'custom' }],
    ['a part of a half day', { leaveHalfDays: 50.5 }, { leaveHalfDays: 'invalid_type' }],
    ['no leave at all', { leaveHalfDays: 0 }, { leaveHalfDays: 'too_small' }],
    ['more than 60 days', { leaveHalfDays: 121 }, { leaveHalfDays: 'too_big' }],
    ['a manager who isn’t an ID', { managerId: 'johan' }, { managerId: 'invalid_format' }],
  ])('refuses %s', (_what, change, codes) => {
    expect(codesOf({ ...profile, ...change })).toEqual(codes);
  });

  it('refuses any other field, such as a reason or a name', () => {
    for (const extra of [{ name: 'Someone else' }, { role: 'owner' }, { sick: true }]) {
      expect(staffProfileBody.safeParse({ ...profile, ...extra }).success).toBe(false);
      expect(ownPhoneBody.safeParse({ phone: null, ...extra }).success).toBe(false);
    }
  });
});
