// Who may do what with an expense (SPEC-finance §4, §5, §7): every pair of roles, every status.
import { describe, expect, it } from 'vitest';
import type { SessionRole } from '../identity/session.ts';
import {
  actionsFor,
  expenseActions,
  refusalFor,
  startsApproved,
  type ExpenseAction,
  type ExpenseFacts,
} from './approval.ts';
import { expenseStatuses, type ExpenseStatus } from './expense.ts';

const kim = { userId: 'kim', role: 'employee' } as const;
const mia = { userId: 'mia', role: 'manager' } as const;
const max = { userId: 'max', role: 'manager' } as const;
const olle = { userId: 'olle', role: 'owner' } as const;
const olga = { userId: 'olga', role: 'owner' } as const;

type Asker = { userId: string; role: SessionRole };

const facts = (changes: Partial<ExpenseFacts> = {}): ExpenseFacts => ({
  status: 'waiting',
  createdBy: 'kim',
  paidBy: 'person',
  paidByUserId: 'kim',
  repaidOn: null,
  hasReceipt: true,
  ...changes,
});
const byCompany = { paidBy: 'company', paidByUserId: null } as const;

describe('who approves (§4)', () => {
  it.each([
    ['an Employee, paid by themselves', kim, 'kim', false],
    ['an Employee, paid by the company', kim, null, false],
    ['a Manager, paid by themselves', mia, 'mia', false],
    ['a Manager, paid by the company', mia, null, true],
    ['a Manager, paid by someone else', mia, 'kim', true],
    ['an Owner, paid by themselves', olle, 'olle', true],
    ['an Owner, paid by the company', olle, null, true],
  ])('entered by %s', (_, asker, paidBy, expected) => {
    expect(startsApproved(asker, paidBy)).toBe(expected);
  });

  it.each<[string, Asker, Partial<ExpenseFacts>, boolean]>([
    ['a Manager an Employee’s', mia, {}, true],
    ['an Owner an Employee’s', olle, {}, true],
    ['another Manager a Manager’s own', max, { createdBy: 'mia', paidByUserId: 'mia' }, true],
    ['an Owner a Manager’s own', olle, { createdBy: 'mia', paidByUserId: 'mia' }, true],
    ['a Manager their own', mia, { createdBy: 'mia', paidByUserId: 'mia' }, false],
    // They sent it as an Employee, and were made a Manager since.
    ['a new Manager what the company paid', mia, { createdBy: 'mia', ...byCompany }, true],
    ['an Employee their own', kim, {}, false],
    ['an Employee someone else’s', kim, { createdBy: 'leo', paidByUserId: 'leo' }, false],
  ])('lets %s: %s', (_, asker, changes, expected) => {
    for (const action of ['approve', 'reject'] as const) {
      expect(refusalFor(action, asker, facts(changes))).toBe(expected ? undefined : 'forbidden');
    }
  });

  it('never lets a role approve money to itself, except an Owner', () => {
    for (const role of ['owner', 'manager', 'employee'] as const) {
      const asker = { userId: 'me', role };
      const own = facts({ createdBy: 'me', paidByUserId: 'me' });
      const isAllowed = refusalFor('approve', asker, own) === undefined;
      expect(isAllowed || startsApproved(asker, 'me')).toBe(role === 'owner');
    }
  });
});

describe('what each status allows (§4, §5, §7)', () => {
  const allowed: Record<ExpenseStatus, Record<'creator' | 'approver', ExpenseAction[]>> = {
    waiting: {
      creator: ['change', 'delete', 'replaceReceipt'],
      approver: ['approve', 'reject'],
    },
    approved: { creator: [], approver: ['cancel', 'repay'] },
    rejected: { creator: ['change', 'delete', 'replaceReceipt'], approver: [] },
    cancelled: { creator: ['copy'], approver: ['copy'] },
  };

  it.each(expenseStatuses)('%s', (status) => {
    expect(actionsFor(kim, facts({ status }))).toEqual(allowed[status].creator);
    expect(actionsFor(mia, facts({ status }))).toEqual(allowed[status].approver);
  });

  it('answers what a status forbids apart from what a person may not do', () => {
    const approved = facts({ status: 'approved' });
    expect(refusalFor('change', kim, approved)).toBe('locked');
    expect(refusalFor('change', mia, approved)).toBe('forbidden');
    expect(refusalFor('delete', olle, facts())).toBe('forbidden');
    expect(refusalFor('approve', mia, approved)).toBe('locked');
    expect(refusalFor('cancel', mia, facts())).toBe('locked');
  });

  it('gives nobody anything on one they neither entered nor may approve', () => {
    const others = facts({ createdBy: 'leo', paidByUserId: 'leo' });
    for (const status of ['waiting', 'approved', 'rejected'] as const) {
      expect(actionsFor(kim, { ...others, status })).toEqual([]);
    }
  });

  it('offers nothing to do as somebody whose account is gone', () => {
    const gone = facts({ createdBy: null, paidByUserId: null, status: 'approved' });
    expect(actionsFor(kim, gone)).toEqual([]);
    // What they paid can still be paid back.
    expect(actionsFor(mia, gone)).toEqual(['cancel', 'repay']);
  });
});

describe('paying people back (§5)', () => {
  const approved = facts({ status: 'approved' });

  it('is only for what a person paid, once', () => {
    expect(refusalFor('repay', mia, { ...approved, ...byCompany })).toBe('locked');
    expect(refusalFor('undoRepayment', mia, approved)).toBe('locked');
    const paidBack = { ...approved, repaidOn: '2026-12-23' } as const;
    expect(refusalFor('repay', mia, paidBack)).toBe('locked');
    expect(refusalFor('undoRepayment', mia, paidBack)).toBeUndefined();
  });

  it('is never a Manager’s own, and an Owner’s can be', () => {
    const mias = { ...approved, createdBy: 'mia', paidByUserId: 'mia' };
    expect(refusalFor('repay', mia, mias)).toBe('forbidden');
    expect(refusalFor('undoRepayment', mia, { ...mias, repaidOn: '2026-12-23' })).toBe('forbidden');
    expect(refusalFor('repay', max, mias)).toBeUndefined();
    expect(refusalFor('repay', olga, { ...approved, paidByUserId: 'olga' })).toBeUndefined();
    expect(refusalFor('repay', kim, approved)).toBe('forbidden');
  });

  it('stays as it was once the expense is cancelled', () => {
    const off = facts({ status: 'cancelled', repaidOn: '2026-12-23' });
    expect(refusalFor('repay', olle, off)).toBe('locked');
    expect(refusalFor('undoRepayment', olle, off)).toBe('locked');
  });
});

describe('the receipt (§7)', () => {
  const missing = { hasReceipt: false };

  it('can be added while one is missing, even to an approved one', () => {
    for (const status of ['waiting', 'approved'] as const) {
      const without = facts({ ...missing, status });
      expect(refusalFor('addReceipt', kim, without)).toBeUndefined();
      expect(refusalFor('addReceipt', mia, without)).toBeUndefined();
      expect(refusalFor('addReceipt', { ...kim, userId: 'leo' }, without)).toBe('forbidden');
      expect(refusalFor('addReceipt', kim, facts({ status }))).toBe('locked');
    }
  });

  it('can be replaced or removed until it’s approved, by whoever entered it', () => {
    for (const status of ['waiting', 'rejected'] as const) {
      expect(refusalFor('replaceReceipt', kim, facts({ status }))).toBeUndefined();
      expect(refusalFor('replaceReceipt', mia, facts({ status }))).toBe('forbidden');
    }
    for (const status of ['approved', 'cancelled'] as const) {
      expect(refusalFor('replaceReceipt', kim, facts({ status }))).toBe('locked');
    }
  });

  it('is added to a rejected one only by whoever corrects it, and never to a cancelled one', () => {
    const rejected = facts({ ...missing, status: 'rejected' });
    expect(refusalFor('addReceipt', kim, rejected)).toBeUndefined();
    expect(refusalFor('addReceipt', mia, rejected)).toBe('forbidden');
    expect(refusalFor('addReceipt', kim, facts({ ...missing, status: 'cancelled' }))).toBe(
      'locked',
    );
  });
});

it('lists every action once', () => {
  expect(new Set(expenseActions).size).toBe(expenseActions.length);
});
