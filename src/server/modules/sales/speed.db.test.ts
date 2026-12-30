// The lists with 10,000 quotes and 10,000 invoices (SPEC-sales §18, T42, T43): the first page, a page
// from the middle, each filter and a search answer within 300 ms, 95 times out of 100, through the real
// routes, and so do one document with its 100 lines and the review that adds up a year's invoices.
// Another company has as many of both, so the time includes keeping them apart. All made up.
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createIdentityApp, type IdentityApp } from '../../../../tests/setup/identity-app.ts';
import { addDays } from '../../../shared/days.ts';
import {
  shownInvoiceStatus,
  type InvoicePage,
  type InvoiceReview,
  type InvoiceSearch,
  type ShownInvoiceStatus,
} from '../../../shared/sales/invoice.ts';
import { maxLines } from '../../../shared/sales/lines.ts';
import {
  quoteStatuses,
  shownStatus,
  type Quote,
  type QuotePage,
  type QuoteSearch,
} from '../../../shared/sales/quote.ts';
import {
  companyProfiles,
  customers,
  invoiceLines,
  invoices,
  quoteLines,
  quotes,
} from '../../db/schema/index.ts';
import { todayAt } from '../company/today.ts';

const perCompany = 10_000;
const customerCount = 10_000;
const linesEach = 3;
const budgetMs = 300;
const runs = 20;
// Runs that all stay just within the budget take longer than Vitest's 5 s, so the budget decides.
vi.setConfig({ testTimeout: 30_000 });
/** A day in December, so the year has invoices enough for the limit, whenever this runs. */
const now = Date.parse('2026-12-15T10:00:00.000Z');
const today = todayAt('SE', new Date(now));

type Row = typeof quotes.$inferInsert;
type InvoiceRow = typeof invoices.$inferInsert;

let t: IdentityApp;
let made: Row[];
let madeInvoices: InvoiceRow[];
let customerIds: string[];
let session: string;

const pick = <T>(from: readonly T[], i: number): T => from[i % from.length] as T;

async function inThousands<R>(rows: readonly R[], insert: (some: R[]) => Promise<unknown>) {
  for (let start = 0; start < rows.length; start += 1000) {
    await insert(rows.slice(start, start + 1000));
  }
}

/** The lines of each document, all alike. */
const linesFor = (companyId: string) =>
  Array.from({ length: linesEach }, (_, position) => ({
    companyId,
    position,
    description: `Line ${position}`,
    quantity: 1000,
    unit: 'piece' as const,
    unitPrice: 10_000,
    vatRate: 'standard' as const,
  }));

/** What a document that went out keeps. The seller's copy is sealed in real life: no list opens it. */
const copy = {
  seller: 'x'.repeat(600),
  buyerAddress: { street: null, street2: null, postalCode: null, city: null, country: 'SE' },
  notes: [],
  smallBusinessExempt: false,
  vatPerRate: [{ basisPoints: 2500, net: 30_000, vat: 7500 }],
  net: 30_000,
  vat: 7500,
  total: 37_500,
};

/**
 * As many invoices as quotes, three of four issued, each due after 30 days. Of four in a row, one is a
 * draft, one is unpaid and one is paid. The fourth is paid too, or cancels the one before it, and then
 * half of what was paid has gone back.
 */
async function fillInvoices(companyId: string, by: string, customerOf: (i: number) => string) {
  const at = new Date();
  const rows = Array.from({ length: perCompany }, (_, i): InvoiceRow => {
    const createdAt = new Date(at.getTime() - i * 60_000);
    const datedOn = addDays(today, -(i % 1500));
    return {
      id: randomUUID(),
      companyId,
      customerId: customerOf(i),
      datedOn,
      supplyFrom: datedOn,
      supplyTo: datedOn,
      paidOn: i % 4 === 2 || i % 8 === 7 ? today : null,
      kind: i % 8 === 3 ? 'cancellation' : 'invoice',
      repaidOn: i % 16 === 3 ? today : null,
      // Which of them the update below issues.
      paymentTermsDays: i % 4 === 0 ? 14 : 30,
      reference: `${i}`.padStart(5, '0'),
      language: 'sv',
      createdBy: by,
      createdAt,
      updatedAt: createdAt,
    };
  });
  for (const [i, row] of rows.entries()) {
    if (row.kind === 'cancellation') row.cancelsInvoiceId = rows[i - 1]?.id ?? null;
  }
  await inThousands(rows, (some) => t.db.insert(invoices).values(some));
  const lines = rows.flatMap(({ id }) =>
    linesFor(companyId).map((one) => ({ ...one, id: randomUUID(), invoiceId: id })),
  );
  await inThousands(lines, (some) => t.db.insert(invoiceLines).values(some));
  // An issued invoice takes no more lines, so the numbers come last, as they do in the app.
  await t.db
    .update(invoices)
    .set({
      ...copy,
      number: sql`concat('F-', ${invoices.reference})`,
      buyerName: 'Made up',
      dueOn: sql`date_add(${invoices.datedOn}, interval 30 day)`,
      issuedBy: by,
    })
    .where(sql`${invoices.companyId} = ${companyId} and ${invoices.paymentTermsDays} = 30`);
  return rows.map((row, i) =>
    i % 4 === 0
      ? row
      : { ...row, number: `F-${row.reference}`, dueOn: addDays(row.datedOn as typeof today, 30) },
  );
}

/** Fills a company with customers and documents, one of each a day going back, several to a customer. */
async function fill(companyId: string, by: string) {
  const at = new Date();
  const ids = Array.from({ length: customerCount }, () => randomUUID());
  await inThousands(
    ids.map((id, i) => ({
      id,
      companyId,
      kind: 'company' as const,
      name: `Customer ${i}`,
      country: 'SE',
      createdAt: at,
      updatedAt: at,
    })),
    (some) => t.db.insert(customers).values(some),
  );
  const rows = Array.from({ length: perCompany }, (_, i): Row => {
    const status = pick(quoteStatuses, i);
    const who = (i * 7) % 2000;
    const datedOn = addDays(today, -(i % 1500));
    const createdAt = new Date(at.getTime() - i * 60_000);
    const draft = {
      id: randomUUID(),
      companyId,
      status,
      customerId: ids[who] ?? null,
      datedOn,
      validUntil: addDays(datedOn, 30),
      reference: `Reference ${i}`,
      text: `Made up, number ${i}. `.repeat(20),
      language: 'sv' as const,
      createdBy: by,
      createdAt,
      updatedAt: createdAt,
    };
    if (status === 'draft') return draft;
    return {
      ...draft,
      ...copy,
      number: `O-${String(i).padStart(5, '0')}`,
      buyerName: `Customer ${who}`,
      sentBy: by,
    };
  });
  await inThousands(rows, (some) => t.db.insert(quotes).values(some));
  await inThousands(
    rows.flatMap((row) =>
      linesFor(companyId).map((one) => ({ ...one, id: randomUUID(), quoteId: row.id })),
    ),
    (some) => t.db.insert(quoteLines).values(some),
  );
  const theirs = await fillInvoices(companyId, by, (i) => pick(ids, (i * 7) % 2000));
  return { rows, ids, invoices: theirs };
}

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  const filled = [];
  for (const [slug, name] of [
    ['nordvik-lund', 'Nordvik & Lund AB'],
    ['bergmann-haustechnik', 'Bergmann Haustechnik GmbH'],
  ] as const) {
    const companyId = await t.addCompany(slug, name);
    const owner = await t.addPerson(`Owner of ${name}`, `owner@${slug}.example`);
    await t.addMember(companyId, owner.id, 'owner');
    filled.push({ owner, ...(await fill(companyId, owner.id)) });
  }
  const [first] = filled;
  if (first === undefined) throw new Error('no company was made');
  made = first.rows;
  madeInvoices = first.invoices;
  customerIds = first.ids;
  session = await t.signIn('nordvik-lund', first.owner);
  await t.clockTo(now);
}, 120_000);

afterAll(async () => {
  await t.close();
});

/** The time that 95 of 100 answers stay within, over `runs` requests one after another. */
async function p95(ask: () => Promise<{ statusCode: number }>): Promise<number> {
  await ask(); // the first one also opens connections
  const times: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    const res = await ask();
    times.push(performance.now() - start);
    expect(res.statusCode).toBe(200);
  }
  times.sort((a, b) => a - b);
  return times[Math.ceil(runs * 0.95) - 1] ?? Infinity;
}

const shown = (row: Row) =>
  shownStatus({ status: row.status, validUntil: row.validUntil ?? null }, today);
const lastYear = Number(today.slice(0, 4)) - 1;

describe('10,000 quotes', () => {
  // Each with which it must find: the other company's quotes never count.
  it.each<[string, () => Partial<QuoteSearch>, (row: Row) => boolean]>([
    ['all of them', () => ({}), () => true],
    ['a page from the middle', () => ({ page: 100 }), () => true],
    [
      'the drafts, with what each comes to',
      () => ({ status: 'draft' }),
      (r) => shown(r) === 'draft',
    ],
    ['the ones that wait for an answer', () => ({ status: 'sent' }), (r) => shown(r) === 'sent'],
    ['the expired ones', () => ({ status: 'expired' }), (r) => shown(r) === 'expired'],
    [
      'one customer’s',
      () => ({ customerId: customerIds[7] ?? null }),
      (r) => r.customerId === customerIds[7],
    ],
    [
      'last year’s accepted ones',
      () => ({ year: lastYear, status: 'accepted' }),
      (r) => r.status === 'accepted' && r.datedOn.startsWith(String(lastYear)),
    ],
    [
      'the ones with a word in them',
      () => ({ search: 'customer 14' }),
      (r) =>
        customerIds.slice(0, 2000).some((id, i) => id === r.customerId && `${i}`.startsWith('14')),
    ],
    ['one, by its number', () => ({ search: 'O-04321' }), (r) => r.number === 'O-04321'],
  ])('%s within 300 ms (p95)', async (name, narrowed, matches) => {
    const payload = {
      search: '',
      status: null,
      customerId: null,
      year: null,
      page: 1,
      ...narrowed(),
    };
    const ask = () =>
      t.request('POST', '/api/c/nordvik-lund/quotes/search', { cookies: [session], payload });
    const { total } = (await ask()).json<QuotePage>();
    const expected = made.filter(matches).length;
    expect(expected).toBeGreaterThan(0);
    expect(total).toBe(expected);
    const time = await p95(ask);
    expect(time, `${name}: ${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });

  it('one draft with 100 lines within 300 ms (p95)', async () => {
    const id = made.find((row) => row.status === 'draft')?.id ?? '';
    const [had] = await t.db.select().from(quoteLines).where(eq(quoteLines.quoteId, id)).limit(1);
    if (had === undefined) throw new Error('the draft has no lines');
    await t.db.insert(quoteLines).values(
      Array.from({ length: maxLines - linesEach }, (_, i) => ({
        ...had,
        id: randomUUID(),
        position: linesEach + i,
      })),
    );
    const ask = () => t.request('GET', `/api/c/nordvik-lund/quotes/${id}`, { cookies: [session] });
    expect((await ask()).json<Quote>().lines).toHaveLength(maxLines);
    const time = await p95(ask);
    expect(time, `${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });
});

describe('10,000 invoices', () => {
  let cancelled: Set<unknown>;
  let paidOn: Map<string, string | null>;
  beforeAll(() => {
    cancelled = new Set(madeInvoices.map((row) => row.cancelsInvoiceId ?? null));
    paidOn = new Map(madeInvoices.map((row) => [row.id, row.paidOn ?? null]));
  });
  const statusOf = (row: InvoiceRow): ShownInvoiceStatus => {
    const original = row.cancelsInvoiceId ?? null;
    const state = {
      issuedOn: row.number === undefined ? null : row.datedOn,
      dueOn: row.dueOn ?? null,
      paidOn: (original === null ? row.paidOn : row.repaidOn) ?? null,
      cancelled: cancelled.has(row.id),
      cancels: original === null ? null : { paidOn: paidOn.get(original) ?? null },
    };
    return shownInvoiceStatus(state, today);
  };

  it.each<[string, () => Partial<InvoiceSearch>, (row: InvoiceRow) => boolean]>([
    ['all of them', () => ({}), () => true],
    ['a page from the middle', () => ({ page: 100 }), () => true],
    [
      'the drafts, with what each comes to',
      () => ({ status: 'draft' }),
      (row) => statusOf(row) === 'draft',
    ],
    ...(['open', 'overdue', 'paid', 'cancelled', 'to-repay', 'cancellation'] as const).map(
      (status) =>
        [
          `the ones with status ${status}`,
          () => ({ status }),
          (row: InvoiceRow) => statusOf(row) === status,
        ] as [string, () => Partial<InvoiceSearch>, (row: InvoiceRow) => boolean],
    ),
    [
      'one customer’s',
      () => ({ customerId: customerIds[7] ?? null }),
      (row) => row.customerId === customerIds[7],
    ],
    [
      'last year’s overdue ones',
      () => ({ year: lastYear, status: 'overdue' }),
      (row) => statusOf(row) === 'overdue' && row.datedOn.startsWith(String(lastYear)),
    ],
    [
      'the ones with a number in them',
      () => ({ search: 'F-014' }),
      (row) => row.number?.startsWith('F-014') === true,
    ],
  ])('%s within 300 ms (p95)', async (name, narrowed, matches) => {
    const payload = {
      search: '',
      status: null,
      customerId: null,
      year: null,
      page: 1,
      ...narrowed(),
    };
    const ask = () =>
      t.request('POST', '/api/c/nordvik-lund/invoices/search', { cookies: [session], payload });
    const { total } = (await ask()).json<InvoicePage>();
    const expected = madeInvoices.filter(matches).length;
    expect(expected).toBeGreaterThan(0);
    expect(total).toBe(expected);
    const time = await p95(ask);
    expect(time, `${name}: ${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });

  it('a review with 100 lines and the year’s sum within 300 ms (p95)', async () => {
    const id = madeInvoices.find((row) => row.number === undefined)?.id ?? '';
    const [had] = await t.db
      .select()
      .from(invoiceLines)
      .where(eq(invoiceLines.invoiceId, id))
      .limit(1);
    if (had === undefined) throw new Error('the draft has no lines');
    await t.db.insert(invoiceLines).values(
      Array.from({ length: maxLines - linesEach }, (_, i) => ({
        ...had,
        id: randomUUID(),
        position: linesEach + i,
      })),
    );
    const at = new Date();
    await t.db.insert(companyProfiles).values({
      id: randomUUID(),
      companyId: had.companyId,
      paymentTermsDays: 30,
      quoteNumbering: 'O-{0001}',
      invoiceNumbering: 'F-{0001}',
      smallBusinessExempt: true,
      fSkatt: false,
      municipalDays: [],
      directors: [],
      createdAt: at,
      updatedAt: at,
    });
    const ask = () =>
      t.request('GET', `/api/c/nordvik-lund/invoices/${id}/review`, { cookies: [session] });
    const review = (await ask()).json<InvoiceReview>();
    expect(review.invoice.lines).toHaveLength(maxLines);
    const year = today.slice(0, 4);
    // What was cancelled doesn't count, and neither does its cancellation.
    const live = new Set<ShownInvoiceStatus>(['open', 'overdue', 'paid']);
    const issued = madeInvoices.filter((r) => live.has(statusOf(r)) && r.datedOn.startsWith(year));
    expect(review.overLimit).toEqual({
      limit: 12_000_000,
      invoiced: issued.length * copy.net + maxLines * 10_000,
    });
    const time = await p95(ask);
    expect(time, `${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });
});
