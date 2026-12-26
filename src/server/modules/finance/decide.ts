// Approving, rejecting and cancelling expenses, and paying people back (SPEC-finance §4, §5, T50).
// - Whoever decides names the version they saw. If the amount or the receipt changed since, nothing
//   is decided.
// - Nobody but an Owner decides about money to themselves (shared/finance/approval.ts).
// - The app moves no money: the day is the one somebody enters.
import { eq } from 'drizzle-orm';
import { addYears } from '../../../shared/days.ts';
import { expenseKeptUntil } from '../../../shared/finance/expense.ts';
import type { CountryCode, IsoDate } from '../../../shared/jurisdiction/types.ts';
import { expenses } from '../../db/schema/index.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { notify } from '../notifications/notify.ts';
import {
  after,
  isRefused,
  takeFor,
  type Change,
  type ExpenseResult,
  type ExpenseRow,
  type Expenses,
} from './expenses.ts';

export type Decision =
  | { readonly action: 'approve' }
  | { readonly action: 'reject'; readonly reason: string | null }
  | { readonly action: 'cancel'; readonly reason: string }
  | { readonly action: 'repay'; readonly repaidOn: IsoDate }
  | { readonly action: 'undoRepayment' };

/** The last day a rejected one is kept: a year after the decision (§10). */
export const rejectedKeptUntil = (decidedOn: IsoDate): IsoDate => addYears(decidedOn, 1);

/** What a decision writes, or why it can't be. */
function columnsFor(
  decision: Decision,
  row: ExpenseRow,
  { country, userId, now }: { country: CountryCode; userId: string; now: Date },
): Partial<ExpenseRow> | 'no-such-day' {
  const today = todayAt(country, now);
  switch (decision.action) {
    case 'approve':
      return {
        status: 'approved',
        decidedBy: userId,
        decidedAt: now,
        keepUntil: expenseKeptUntil(country, row.spentOn),
      };
    case 'reject':
      return {
        status: 'rejected',
        reason: decision.reason,
        decidedBy: userId,
        decidedAt: now,
        keepUntil: rejectedKeptUntil(today),
      };
    case 'cancel':
      return {
        status: 'cancelled',
        reason: decision.reason,
        cancelledBy: userId,
        cancelledAt: now,
      };
    case 'repay': {
      const { repaidOn } = decision;
      if (repaidOn < row.spentOn || repaidOn > today) return 'no-such-day';
      return { repaidOn, repaidBy: userId };
    }
    case 'undoRepayment':
      return { repaidOn: null, repaidBy: null };
  }
}

export function createDecisions({ write }: Pick<Expenses, 'write'>) {
  return {
    decide(
      companyId: string,
      id: string,
      decision: Decision,
      change: Change,
    ): Promise<ExpenseResult> {
      const { by, now } = change;
      return write(companyId, async (scope: CompanyScope, country) => {
        const taken = await takeFor(scope, id, decision.action, change);
        if (isRefused(taken)) return taken;
        const { row } = taken;
        const columns = columnsFor(decision, row, { country, userId: by.userId, now });
        if (typeof columns === 'string') return columns;
        const saved = { ...columns, updatedAt: after(row, now) };
        await scope.update(expenses).set(saved).where(eq(expenses.id, id));
        if (decision.action === 'reject' && row.createdBy !== null) {
          await notify(
            scope,
            {
              recipients: [row.createdBy],
              type: 'expense.rejected',
              subject: { kind: 'expense', id },
              actorUserId: by.userId,
              params: {},
            },
            now,
          );
        }
        return { row: { ...row, ...saved } };
      });
    },
  };
}
