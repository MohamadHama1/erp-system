// A customer's history (SPEC-insights §6, T55): the parts that `customers`, `calendar` and `sales` give,
// in one timeline. It reads no table itself. Quotes and invoices aren't asked for without `sales:read`,
// so nothing about them can slip out, not even that there are any (ADM-1). The questions are asked one
// after the other: the database has five connections for everyone.
import { can } from '../../../shared/identity/permissions.ts';
import {
  comingUpSize,
  historyPageSize,
  startAfter,
  startNow,
  timelinePage,
  type CustomerHistory,
  type Place,
} from '../../../shared/insights/history.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { appointmentEntries, appointmentsToCome } from '../calendar/with-customer.ts';
import { todayAt } from '../company/today.ts';
import { isCustomer, noteEntries } from '../customers/history.ts';
import type { Names } from '../identity/named-members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { invoiceEntries, quoteEntries } from '../sales/for-customer.ts';
import type { Asker } from '../staff/reach.ts';

/** A page of it, or undefined when the company has no such customer. */
export async function readHistory(
  scope: CompanyScope,
  viewer: Asker & { readonly country: CountryCode },
  names: Names,
  { customerId, before, now }: { customerId: string; before: Place | undefined; now: Date },
): Promise<CustomerHistory | undefined> {
  if (!(await isCustomer(scope, customerId))) return undefined;
  const { timeZone } = getJurisdiction(viewer.country);
  const { moment, document } =
    before === undefined ? startNow(now, timeZone) : startAfter(before, timeZone);
  // One more than a page has, to know whether there's more.
  const most = historyPageSize + 1;

  const timed = { start: moment, most, timeZone };
  const found = [
    ...(await noteEntries(scope, customerId, names, timed)),
    ...(await appointmentEntries(scope, customerId, names, timed)),
  ];
  if (can(viewer.role, 'sales:read')) {
    const dated = { start: document, most, today: todayAt(viewer.country, now) };
    found.push(...(await quoteEntries(scope, customerId, dated)));
    found.push(...(await invoiceEntries(scope, customerId, dated)));
  }
  const page = { timeZone, ...timelinePage(found) };
  if (before !== undefined) return page;
  const toCome = { now, most: comingUpSize, timeZone };
  return { ...page, comingUp: await appointmentsToCome(scope, customerId, names, toCome) };
}
