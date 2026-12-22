// Test helper: a customer's deletion that always clashes with a request (SPEC-customers §11, T33).
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import type { Database } from '../../src/server/db/client.ts';
import { companies, customers } from '../../src/server/db/schema/index.ts';

/**
 * Deletes a customer while `request` runs, locking as `privacy` does: the company's row first,
 * then the customer's. The request locks them the other way round, so the database has to stop one
 * of the two. It stops the one that has done less, which the extra rows make the request.
 */
export async function deleteCustomerDuring<T>(
  db: Database,
  { companyId, customerId }: { companyId: string; customerId: string },
  request: () => Promise<T>,
): Promise<T> {
  const answer = await db.transaction(async (tx) => {
    await tx.select().from(companies).where(eq(companies.id, companyId)).for('update');
    const at = new Date();
    await tx.insert(customers).values(
      Array.from({ length: 100 }, () => ({
        id: randomUUID(),
        companyId,
        kind: 'person' as const,
        name: 'Anna Berg',
        country: 'SE',
        createdAt: at,
        updatedAt: at,
      })),
    );
    const running = request();
    await wait(250); // it now holds the customer, and waits for the company
    await tx.delete(customers).where(eq(customers.id, customerId));
    // Wrapped, so the transaction can end before the request does.
    return { running };
  });
  return answer.running;
}
