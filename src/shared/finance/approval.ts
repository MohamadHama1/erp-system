// Who may do what with an expense (SPEC-finance §4, §5, §7, T50). The server checks every change with
// these, and tells the page which ones to offer.
// The rule behind it: a Manager can do the company's bookkeeping on their own, but nobody except an
// Owner approves money to themselves.
import { can } from '../identity/permissions.ts';
import type { SessionRole } from '../identity/session.ts';
import type { IsoDate } from '../jurisdiction/types.ts';
import type { ExpenseStatus, Payer } from './expense.ts';

/** Who is asking, as their session has them. */
export interface Asker {
  readonly userId: string;
  readonly role: SessionRole;
}

/** What the rules look at. A person is null once their account is deleted. */
export interface ExpenseFacts {
  readonly status: ExpenseStatus;
  readonly createdBy: string | null;
  readonly paidBy: Payer;
  readonly paidByUserId: string | null;
  readonly repaidOn: IsoDate | null;
  readonly hasReceipt: boolean;
}

const isApprover = ({ role }: Asker) => can(role, 'expenses:approve');

/** Whether they may decide about money that goes to `paidByUserId`, or to nobody when it's null. */
export const mayDecide = (asker: Asker, paidByUserId: string | null) =>
  isApprover(asker) && (asker.role === 'owner' || asker.userId !== paidByUserId);

/** Whether an expense they enter is approved at once, or waits for someone else (§4). */
export const startsApproved = (enteredBy: Asker, paidByUserId: string | null) =>
  mayDecide(enteredBy, paidByUserId);

interface Rule {
  readonly who: (asker: Asker, expense: ExpenseFacts) => boolean;
  readonly when: (expense: ExpenseFacts) => boolean;
}

const entered = (asker: Asker, { createdBy }: ExpenseFacts) => createdBy === asker.userId;
const decides = (asker: Asker, { paidByUserId }: ExpenseFacts) => mayDecide(asker, paidByUserId);
const isIn =
  (...statuses: ExpenseStatus[]) =>
  ({ status }: ExpenseFacts) =>
    statuses.includes(status);
/** Approved, and a person paid it. */
const isOwed = (expense: ExpenseFacts) =>
  expense.status === 'approved' && expense.paidBy === 'person';

const rules = {
  /** Changing a rejected one sends it again. */
  change: { who: entered, when: isIn('waiting', 'rejected') },
  delete: { who: entered, when: isIn('waiting', 'rejected') },
  approve: { who: decides, when: isIn('waiting') },
  reject: { who: decides, when: isIn('waiting') },
  cancel: { who: isApprover, when: isIn('approved') },
  repay: { who: decides, when: (expense) => isOwed(expense) && expense.repaidOn === null },
  undoRepayment: { who: decides, when: (expense) => isOwed(expense) && expense.repaidOn !== null },
  /** On a rejected one that's part of correcting it, so only for whoever entered it. */
  addReceipt: {
    who: (asker, expense) =>
      entered(asker, expense) || (isApprover(asker) && expense.status !== 'rejected'),
    when: (expense) => !expense.hasReceipt && isIn('waiting', 'approved', 'rejected')(expense),
  },
  /** Or removing it. */
  replaceReceipt: {
    who: entered,
    when: (expense) => expense.hasReceipt && isIn('waiting', 'rejected')(expense),
  },
  /** Anyone who can open it. The copy is theirs, with everything above for it. */
  copy: { who: () => true, when: isIn('cancelled') },
} as const satisfies Record<string, Rule>;

export type ExpenseAction = keyof typeof rules;
export const expenseActions = Object.keys(rules) as readonly ExpenseAction[];

/**
 * Why they can't do that with an expense they can open: it isn't theirs to do, or its status
 * doesn't allow it. Undefined when they can.
 */
export function refusalFor(
  action: ExpenseAction,
  asker: Asker,
  expense: ExpenseFacts,
): 'forbidden' | 'locked' | undefined {
  const { who, when }: Rule = rules[action];
  if (!who(asker, expense)) return 'forbidden';
  return when(expense) ? undefined : 'locked';
}

/** Everything they can do with it now, for the page. */
export const actionsFor = (asker: Asker, expense: ExpenseFacts): ExpenseAction[] =>
  expenseActions.filter((action) => refusalFor(action, asker, expense) === undefined);
