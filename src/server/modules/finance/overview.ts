// The monthly overview (SPEC-finance §8, T51): added up by the database each time, from paid invoices
// and approved expenses. Only sums leave it.
import { and, count, eq, gte, lte, sql, sum } from 'drizzle-orm';
import { overviewOf, type Overview } from '../../../shared/finance/overview.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { monthOf } from '../../db/months.ts';
import { expenses } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { incomeByMonth } from '../sales/income.ts';

/** What was spent, without the VAT that's deducted. Without a rate, the whole amount counts (§6). */
const spent = sum(sql`${expenses.amount} - coalesce(${expenses.vatAmount}, 0)`);

async function expensesByMonth(scope: CompanyScope): Promise<Map<string, number>> {
  const months = await scope
    .select({ month: monthOf(expenses.spentOn), spent })
    .from(expenses)
    .where(eq(expenses.status, 'approved'))
    .groupBy(monthOf(expenses.spentOn));
  return new Map(months.map((one) => [one.month, Number(one.spent)]));
}

/** A year of a company's figures, this one when none is asked for. `today` is the company's own. */
export async function readOverview(
  scope: CompanyScope,
  { today, year = Number(today.slice(0, 4)) }: { today: IsoDate; year?: number | undefined },
): Promise<Overview> {
  const [income, spentByMonth, [open]] = await Promise.all([
    incomeByMonth(scope),
    expensesByMonth(scope),
    scope
      .select({ total: count() })
      .from(expenses)
      .where(
        and(
          eq(expenses.status, 'waiting'),
          gte(expenses.spentOn, `${year}-01-01`),
          lte(expenses.spentOn, `${year}-12-31`),
        ),
      ),
  ]);
  const figures = { income, expenses: spentByMonth };
  return {
    ...overviewOf(figures, { year, thisMonth: today.slice(0, 7) }),
    waiting: open?.total ?? 0,
  };
}
