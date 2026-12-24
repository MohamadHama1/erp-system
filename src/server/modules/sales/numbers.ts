// The numbers of quotes and invoices (SPEC-sales §7): one counter per company, kind and
// year. It moves only in the transaction that sends or issues, which holds the company's row, so two
// people at once get two numbers in a row, and one that fails leaves no gap.
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { formatNumber, restartsEachYear } from '../../../shared/company/numbering.ts';
import { documentCounters, invoices, quotes } from '../../db/schema/index.ts';
import type { CompanyDocuments, DocumentKind } from '../company/documents.ts';
import type { CompanyScope } from '../identity/scope.ts';

/** The counter's row for a document that goes out in `year`, if there is one yet. */
async function seriesOf(scope: CompanyScope, kind: DocumentKind, pattern: string, year: number) {
  const counted = restartsEachYear(pattern) ? year : 0;
  const [row] = await scope
    .select({ id: documentCounters.id, last: documentCounters.last })
    .from(documentCounters)
    .where(and(eq(documentCounters.kind, kind), eq(documentCounters.year, counted)));
  return { year: counted, id: row?.id, next: (row?.last ?? 0) + 1 };
}

/** Takes the next number. Only inside a transaction that holds the company's row. */
export async function takeNumber(
  scope: CompanyScope,
  kind: DocumentKind,
  pattern: string,
  year: number,
): Promise<string> {
  const series = await seriesOf(scope, kind, pattern, year);
  if (series.id === undefined) {
    await scope
      .insert(documentCounters)
      .values({ id: randomUUID(), kind, year: series.year, last: series.next });
  } else {
    await scope
      .update(documentCounters)
      .set({ last: series.next })
      .where(eq(documentCounters.id, series.id));
  }
  return formatNumber(pattern, { year, counter: series.next });
}

/** What the company's page asks (SPEC-company §5 and §7). */
export const salesDocuments: CompanyDocuments = {
  async any(scope) {
    // A counter outlives its documents: a deleted customer can take a company's only sent quote.
    const counts = await Promise.all(
      [quotes, invoices, documentCounters].map((table) => scope.count(table)),
    );
    return counts.some((rows) => rows > 0);
  },
  async issued(scope, kind) {
    return (await scope.count(documentCounters, eq(documentCounters.kind, kind))) > 0;
  },
  async nextNumber(scope, kind, pattern, year) {
    const { next } = await seriesOf(scope, kind, pattern, year);
    return formatNumber(pattern, { year, counter: next });
  },
};
