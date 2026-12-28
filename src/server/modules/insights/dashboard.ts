// The dashboard (SPEC-insights §4, T53): each module's own answer for this person, put together. It
// reads no table itself, and a part the role may not see isn't asked for, so it can't slip out
// (ADM-1). Parts are read one after the other: the database has five connections for everyone.
import { can } from '../../../shared/identity/permissions.ts';
import { dashboardListSize, type Dashboard } from '../../../shared/insights/dashboard.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { stillToCome } from '../calendar/still-to-come.ts';
import { todayAt } from '../company/today.ts';
import { expensesToDecide } from '../finance/list.ts';
import type { Names } from '../identity/named-members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { incomeByMonth } from '../sales/income.ts';
import { openInvoices } from '../sales/open.ts';
import { leaveToDecide } from '../staff/to-decide.ts';
import type { Asker } from '../staff/reach.ts';
import { dueTasks } from '../tasks/due.ts';

export async function readDashboard(
  scope: CompanyScope,
  viewer: Asker & { readonly country: CountryCode },
  names: Names,
  now: Date,
): Promise<Dashboard> {
  const today = todayAt(viewer.country, now);
  const most = dashboardListSize;
  const everyones = {
    today,
    tasks: await dueTasks(scope, viewer.userId, { today, most }),
    appointments: await stillToCome(scope, viewer, names, { now, most }),
  };
  if (!can(viewer.role, 'finance:read')) return everyones;

  const { open, overdue } = await openInvoices(scope, today);
  const income = await incomeByMonth(scope);
  return {
    ...everyones,
    waiting: {
      overdue,
      leave: await leaveToDecide(scope, viewer),
      expenses: await expensesToDecide(scope, viewer),
    },
    income: income.get(today.slice(0, 7)) ?? 0,
    openInvoices: open,
  };
}
