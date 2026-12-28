// The list of expenses (SPEC-finance §9, T50): a page of what matches, with how many there are and
// what they come to. An Employee's sum is over their own, as their list is.
import { and, asc, count, desc, eq, gte, isNull, lte, ne, or, sum, type SQL } from 'drizzle-orm';
import type { Asker } from '../../../shared/finance/approval.ts';
import {
  expensePageSize,
  monthDays,
  type ExpenseFilter,
  type ExpensePage,
  type ExpenseSearch,
} from '../../../shared/finance/expense.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { expenses } from '../../db/schema/index.ts';
import { contains } from '../../db/search.ts';
import { readMembers, type Names } from '../identity/named-members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { peopleBy, withinReach } from './expenses.ts';

/** Approved, paid by a person, and not paid back yet (§5). */
export const isToPayBack = and(
  eq(expenses.status, 'approved'),
  eq(expenses.paidBy, 'person'),
  isNull(expenses.repaidOn),
);

const inStatus = (status: ExpenseFilter): SQL | undefined =>
  status === 'to-pay-back' ? isToPayBack : eq(expenses.status, status);

function inMonth(month: string): SQL | undefined {
  const { first, last } = monthDays(month);
  return and(gte(expenses.spentOn, first), lte(expenses.spentOn, last));
}

/**
 * How many wait for this person's decision (SPEC-insights §4, T53), by the same rule as `mayDecide`:
 * only an Owner decides about money that goes to themselves.
 */
export async function expensesToDecide(scope: CompanyScope, asker: Asker): Promise<number> {
  if (!can(asker.role, 'expenses:approve')) return 0;
  const [found] = await scope
    .select({ total: count() })
    .from(expenses)
    .where(
      and(
        eq(expenses.status, 'waiting'),
        asker.role === 'owner'
          ? undefined
          : or(isNull(expenses.paidByUserId), ne(expenses.paidByUserId, asker.userId)),
      ),
    );
  return found?.total ?? 0;
}

export const createExpenseList = (names: Names) => ({
  async search(
    scope: CompanyScope,
    asker: Asker,
    { search, status, month, person: personId, page }: ExpenseSearch,
  ): Promise<ExpensePage> {
    const members = await readMembers(scope, names);
    const found = [...members].find(([, member]) => member.id === personId);
    // Someone who isn't there, or isn't any more, has none.
    if (personId !== null && found === undefined) {
      return { items: [], total: 0, sum: 0, page, person: null };
    }
    const userId = found?.[0];
    const { person, paidBy } = peopleBy(members);
    const theirs = (id: string) =>
      status === 'to-pay-back'
        ? eq(expenses.paidByUserId, id)
        : or(eq(expenses.createdBy, id), eq(expenses.paidByUserId, id));
    const where = and(
      withinReach(asker),
      status === null ? undefined : inStatus(status),
      month === null ? undefined : inMonth(month),
      userId === undefined ? undefined : theirs(userId),
      search === ''
        ? undefined
        : or(contains(expenses.supplier, search), contains(expenses.description, search)),
    );
    const [rows, [all]] = await Promise.all([
      scope
        .select({
          id: expenses.id,
          spentOn: expenses.spentOn,
          supplier: expenses.supplier,
          amount: expenses.amount,
          status: expenses.status,
          paidBy: expenses.paidBy,
          paidByUserId: expenses.paidByUserId,
          createdBy: expenses.createdBy,
          repaidOn: expenses.repaidOn,
          receiptType: expenses.receiptType,
        })
        .from(expenses)
        .where(where)
        // The ID last keeps pages from overlapping.
        .orderBy(desc(expenses.spentOn), desc(expenses.createdAt), asc(expenses.id))
        .limit(expensePageSize)
        .offset((page - 1) * expensePageSize),
      scope
        .select({ total: count(), sum: sum(expenses.amount) })
        .from(expenses)
        .where(where),
    ]);
    return {
      items: rows.map(({ paidByUserId, createdBy, receiptType, ...row }) => ({
        ...row,
        paidBy: paidBy({ paidBy: row.paidBy, paidByUserId }),
        enteredBy: person(createdBy),
        hasReceipt: receiptType !== null,
      })),
      total: all?.total ?? 0,
      sum: Number(all?.sum ?? 0),
      page,
      person: person(userId ?? null),
    };
  },
});
