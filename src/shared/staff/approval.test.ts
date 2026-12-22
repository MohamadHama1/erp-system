// Who decides whose leave, and what each person can do with it (SPEC-staff §4, §5, T35), for every
// pair of roles and every status.
import { describe, expect, it } from 'vitest';
import type { SessionRole } from '../identity/session.ts';
import { leaveActions, mayDecide } from './approval.ts';
import type { LeaveStatus, LeaveType } from './leave.ts';

const person = (role: SessionRole, managerUserId: string | null = null) => ({
  userId: 'person',
  role,
  managerUserId,
});
const actor = (role: SessionRole) => ({ userId: 'actor', role });

describe('who decides whose leave', () => {
  it.each([
    // [who asks, who would decide, the link between them, whether they may]
    ['employee', 'owner', false, true],
    ['employee', 'owner', true, true],
    ['employee', 'manager', true, true],
    ['employee', 'manager', false, false],
    ['employee', 'employee', false, false],
    ['employee', 'employee', true, false],
    ['manager', 'owner', false, true],
    ['manager', 'owner', true, true],
    ['manager', 'manager', false, false],
    // Left over from when they were an Employee: a Manager never decides for an equal.
    ['manager', 'manager', true, false],
    ['manager', 'employee', true, false],
    // An Owner has nobody above them.
    ['owner', 'owner', false, false],
    ['owner', 'owner', true, false],
    ['owner', 'manager', true, false],
    ['owner', 'employee', true, false],
  ] as const)(
    'a request by an %s, for an %s (their manager: %s): %s',
    (asks, role, linked, may) => {
      expect(mayDecide(actor(role), person(asks, linked ? 'actor' : 'another'))).toBe(may);
    },
  );

  it.each(['owner', 'manager', 'employee'] as const)('never an %s’s own', (role) => {
    expect(mayDecide({ userId: 'me', role }, { userId: 'me', role, managerUserId: 'me' })).toBe(
      false,
    );
  });
});

describe('what they can do with it', () => {
  const today = '2026-06-15';
  const leave = (
    status: LeaveStatus,
    firstDay: `${number}-${number}-${number}` = '2026-06-16',
    type: LeaveType = 'vacation',
  ) => ({ type, status, firstDay });
  const own = { own: true, decides: false, role: 'employee' } as const;
  const ownOwner = { own: true, decides: false, role: 'owner' } as const;
  const approver = { own: false, decides: true, role: 'manager' } as const;
  /** An Owner who looks at another Owner's leave. */
  const onlooker = { own: false, decides: false, role: 'owner' } as const;

  it('pending: the person cancels it, the approver decides it', () => {
    expect(leaveActions(leave('pending'), own, today)).toEqual(['cancel']);
    expect(leaveActions(leave('pending', '2026-06-01'), own, today)).toEqual(['cancel']);
    expect(leaveActions(leave('pending'), approver, today)).toEqual(['decide']);
    expect(leaveActions(leave('pending'), onlooker, today)).toEqual([]);
  });

  it('approved: the person cancels it until it starts, the approver any time', () => {
    expect(leaveActions(leave('approved', '2026-06-16'), own, today)).toEqual(['cancel']);
    expect(leaveActions(leave('approved', '2026-06-15'), own, today)).toEqual([]);
    expect(leaveActions(leave('approved', '2026-06-01'), own, today)).toEqual([]);
    expect(leaveActions(leave('approved', '2026-06-01'), approver, today)).toEqual(['cancel']);
    // An Owner has no approver to ask.
    expect(leaveActions(leave('approved', '2026-06-01'), ownOwner, today)).toEqual(['cancel']);
    expect(leaveActions(leave('approved'), onlooker, today)).toEqual([]);
  });

  it('sick: the person and the approver move its last day, and the approver cancels it', () => {
    const sick = leave('approved', '2026-06-15', 'sick');
    expect(leaveActions(sick, own, today)).toEqual(['move-last-day']);
    expect(leaveActions(sick, approver, today)).toEqual(['move-last-day', 'cancel']);
    expect(leaveActions(sick, ownOwner, today)).toEqual(['move-last-day', 'cancel']);
    expect(leaveActions(sick, onlooker, today)).toEqual([]);
    // Reported for tomorrow, and well again after all.
    expect(leaveActions(leave('approved', '2026-06-16', 'sick'), own, today)).toEqual([
      'move-last-day',
      'cancel',
    ]);
  });

  it.each(['rejected', 'cancelled'] as const)('%s: nothing, for anyone', (status) => {
    for (const viewer of [own, ownOwner, approver, onlooker]) {
      expect(leaveActions(leave(status, '2026-06-16', 'sick'), viewer, today)).toEqual([]);
    }
  });
});
