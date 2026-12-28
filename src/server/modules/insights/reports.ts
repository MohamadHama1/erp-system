// The reports (SPEC-insights §5, T54): the sums that `sales` gives, put together. It reads no table
// itself. The questions are asked one after the other: the database has five connections for everyone.
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import {
  customerIncome,
  incomeUntil,
  openByAge,
  type Reports,
} from '../../../shared/insights/reports.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { incomeByCustomer, incomeByMonth } from '../sales/income.ts';
import { openByDueDate } from '../sales/open.ts';

/** `today` is the company's own. */
export async function readReports(scope: CompanyScope, today: IsoDate): Promise<Reports> {
  const thisMonth = today.slice(0, 7);
  return {
    thisMonth,
    income: incomeUntil(await incomeByMonth(scope), thisMonth),
    customers: customerIncome(await incomeByCustomer(scope, Number(today.slice(0, 4)))),
    openInvoices: openByAge(await openByDueDate(scope), today),
  };
}
