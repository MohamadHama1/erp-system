// Telling people that an invoice is overdue (SPEC-sales §6, §12, T45): Owners and Managers, once per
// invoice, the first night after its due date has passed at the company.
// The daily job (SPEC-privacy §10) runs across every company, so this file reaches the database
// directly, as retention.ts does (eslint.config.js lists them): it reads which invoices there are, and
// then writes through each company's own scope.
import { and, asc, eq, inArray, isNull, lt, or } from 'drizzle-orm';
import { retryOnClash } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import { companies, invoices, memberships, roles } from '../../db/schema/index.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { countryCodes } from '../../../shared/jurisdiction/index.ts';
import { todayAt } from '../company/today.ts';
import { companyTransaction } from '../identity/company-record.ts';
import { notify } from '../notifications/notify.ts';
import { cancellation, isItsCancellation, isUnpaid } from './invoices.ts';

/** Whoever can open an invoice. */
const recipients = roles.filter((role) => can(role, 'sales:read'));

/** Tells people about every overdue invoice they haven't been told of, and says how many there were. */
export async function notifyOverdueInvoices(db: Database, now: Date): Promise<number> {
  const untold = and(isUnpaid, isNull(invoices.overdueNotifiedAt));
  const due = await db
    .select({ id: invoices.id, companyId: invoices.companyId })
    .from(invoices)
    .innerJoin(companies, eq(companies.id, invoices.companyId))
    .leftJoin(cancellation, isItsCancellation)
    .where(
      and(
        untold,
        or(
          ...countryCodes.map((country) =>
            and(eq(companies.country, country), lt(invoices.dueOn, todayAt(country, now))),
          ),
        ),
      ),
    )
    .orderBy(asc(invoices.dueOn), asc(invoices.id));

  const transaction = companyTransaction(db);
  let told = 0;
  for (const { id, companyId } of due) {
    const isTold = await retryOnClash(() =>
      transaction(companyId, async (scope) => {
        // Someone may have entered its payment or cancelled it since. Now nobody can.
        const [still] = await scope
          .select({ id: invoices.id })
          .from(invoices)
          .leftJoin(cancellation, isItsCancellation)
          .where(and(eq(invoices.id, id), untold));
        if (still === undefined) return false;
        const people = await scope
          .select({ userId: memberships.userId })
          .from(memberships)
          .where(inArray(memberships.role, recipients));
        await notify(
          scope,
          {
            recipients: people.map(({ userId }) => userId),
            type: 'invoice.overdue',
            subject: { kind: 'invoice', id },
            actorUserId: null,
            params: {},
          },
          now,
        );
        await scope.update(invoices).set({ overdueNotifiedAt: now }).where(eq(invoices.id, id));
        return true;
      }),
    );
    if (isTold) told += 1;
  }
  return told;
}
