// Payments, cancellation invoices and overdue invoices against the test database (SPEC-sales §6, §12,
// §14, §17, T45): who may enter and undo them (ADM-1, ADM-2), the days money can have arrived, the
// cancellation with its own number and every amount below zero, what's still to repay, the quote that's
// free again, and Owners and Managers told once about an overdue invoice. Each change is one event in
// the security log with no amount and no name (LOG-1, LOG-2). The database's own lock is in
// invoice-lock.db.test.ts, and the cross-company half in tests/tenancy.db.test.ts. Everyone is made up.
import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { IdentityApp } from '../../../../tests/setup/identity-app.ts';
import { readPdf } from '../../../../tests/setup/read-pdf.ts';
import {
  createSalesApp,
  day,
  errorOf,
  line,
  now,
  refusal,
  swedish,
  today,
  type SalesApp,
  type Who,
} from '../../../../tests/setup/sales-app.ts';
import type { NotificationPage } from '../../../shared/notifications/types.ts';
import type {
  Invoice,
  InvoiceInput,
  InvoicePage,
  InvoiceReview,
  ShownInvoiceStatus,
} from '../../../shared/sales/invoice.ts';
import type { Quote } from '../../../shared/sales/quote.ts';
import {
  customers,
  documentCounters,
  invoiceLines,
  invoices,
  memberships,
  notifications,
  sessions,
} from '../../db/schema/index.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { companyTransaction } from '../identity/company-record.ts';
import { createCancellations } from './cancel.ts';
import { notifyOverdueInvoices } from './overdue.ts';

let app: SalesApp;
let t: IdentityApp;
let lindholm: string;
let hansen: string;

const request: SalesApp['request'] = (...args) => app.request(...args);
async function ok<T>(asked: ReturnType<SalesApp['request']>): Promise<T> {
  const res = await asked;
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json<T>();
}
const one = (id: string, who: Who = 'johan') => ok<Invoice>(request('GET', `/invoices/${id}`, who));

const input = (over: Partial<InvoiceInput> = {}): InvoiceInput => ({
  customerId: lindholm,
  lines: [line()],
  supplyFrom: '2027-01-11',
  supplyTo: '2027-01-12',
  paymentTermsDays: 30,
  reference: null,
  text: null,
  language: 'sv',
  ...over,
});
const draft = (over: Partial<InvoiceInput> = {}, who: Who = 'johan') => {
  // A moment after the last one, so the list has an order.
  t.clock.now += 1;
  return ok<Invoice>(request('POST', '/invoices', who, input(over)));
};
async function issue(invoice: Invoice, who: Who = 'johan'): Promise<Invoice> {
  const path = `/invoices/${invoice.id}`;
  const { printed, confirm } = await ok<InvoiceReview>(request('GET', `${path}/review`, who));
  const seen = { updatedAt: invoice.updatedAt, printed, confirmed: confirm };
  return ok(request('POST', `${path}/issue`, who, seen));
}
const issued = async (over: Partial<InvoiceInput> = {}, who: Who = 'johan') =>
  issue(await draft(over, who), who);

const pay = (
  { id, updatedAt }: Pick<Invoice, 'id' | 'updatedAt'>,
  paidOn: unknown = today,
  who: Who = 'johan',
) => request('POST', `/invoices/${id}/payment`, who, { paidOn, updatedAt });
const paid = async (over: Partial<InvoiceInput> = {}) => ok<Invoice>(pay(await issued(over)));

/** As if they had just confirmed a code. The first test of `cancelling` does it for real. */
const freshCode = () => t.db.update(sessions).set({ reauthenticatedAt: new Date(t.clock.now) });
const cancel = ({ id, updatedAt }: Pick<Invoice, 'id' | 'updatedAt'>, who: Who = 'astrid') =>
  request('POST', `/invoices/${id}/cancel`, who, { updatedAt });
async function cancelled(invoice: Invoice, who: Who = 'astrid'): Promise<Invoice> {
  await freshCode();
  return ok<Invoice>(cancel(invoice, who));
}

const list = (status: ShownInvoiceStatus | null) =>
  ok<InvoicePage>(
    request('POST', '/invoices/search', 'johan', {
      search: '',
      status,
      customerId: null,
      year: null,
      page: 1,
    }),
  );
async function rowOf(id: string) {
  const [row] = await t.db.select().from(invoices).where(eq(invoices.id, id));
  if (row === undefined) throw new Error('no such invoice');
  return row;
}

beforeAll(async () => {
  app = await createSalesApp();
  ({ t } = app);
});
afterAll(() => t.close());
beforeEach(async () => {
  ({ lindholm, hansen } = await app.startOver());
  await t.db.delete(notifications);
  await t.db.update(sessions).set({ reauthenticatedAt: null });
});

describe('who may enter a payment or cancel an invoice (ADM-1)', () => {
  it('is Owners and Managers for a payment, and Owners alone for cancelling', async () => {
    const invoice = await issued();
    await freshCode();
    const denied = await t.storedDuring('access_denied', async () => {
      expect(refusal(await pay(invoice, today, 'layla'))).toEqual([403, 'FORBIDDEN']);
      expect(refusal(await cancel(invoice, 'layla'))).toEqual([403, 'FORBIDDEN']);
      expect(refusal(await cancel(invoice, 'johan'))).toEqual([403, 'FORBIDDEN']);
    });
    expect(denied.map((event) => event.userId).sort()).toEqual(
      [app.people.layla.id, app.people.layla.id, app.people.johan.id].sort(),
    );
    expect(await one(invoice.id)).toEqual(invoice);
    expect(await t.db.$count(invoices)).toBe(1);
  });

  it('takes the CSRF token, on both (SES-3)', async () => {
    const invoice = await issued();
    await freshCode();
    const { updatedAt } = invoice;
    for (const [path, payload] of [
      ['payment', { paidOn: today, updatedAt }],
      ['cancel', { updatedAt }],
    ] as const) {
      const res = await t.app.inject({
        method: 'POST',
        url: `/api/c/${swedish}/invoices/${invoice.id}/${path}`,
        remoteAddress: '10.45.0.9',
        headers: { cookie: app.session.astrid, origin: 'https://evil.example' },
        payload,
      });
      expect(res.statusCode, path).toBe(403);
    }
    expect(await one(invoice.id)).toEqual(invoice);
  });
});

describe('marking as paid (§6)', () => {
  it('keeps the day the money arrived and who entered it, and changes nothing else', async () => {
    const invoice = await issued();
    expect(invoice).toMatchObject({
      status: 'open',
      paidOn: null,
      paidBy: null,
      // From the first day of supply until today.
      paymentDays: { from: '2027-01-11', to: today },
    });
    const now = await ok<Invoice>(pay(invoice, '2027-01-12'));
    expect(now).toEqual({
      ...invoice,
      status: 'paid',
      paidOn: '2027-01-12',
      paidBy: 'Johan Ek',
      updatedAt: now.updatedAt,
    });
    expect(now.updatedAt > invoice.updatedAt).toBe(true);
    expect(await one(invoice.id)).toEqual(now);
  });

  it.each<[string, string]>([
    ['before the first day of supply', '2027-01-10'],
    ['after today', '2027-01-14'],
  ])('refuses a day %s, and names the field', async (_, paidOn) => {
    const invoice = await issued();
    const res = await pay(invoice, paidOn);
    expect(res.statusCode).toBe(422);
    expect(Object.keys(errorOf(res).fields ?? {})).toEqual(['body.paidOn']);
    expect(await one(invoice.id)).toEqual(invoice);
  });

  it('goes by the company’s own day', async () => {
    const invoice = await issued();
    // Half past midnight in Stockholm, still the day before in London.
    await app.setClock(Date.parse('2027-01-13T23:30:00.000Z'));
    expect((await ok<Invoice>(pay(invoice, '2027-01-14'))).paidOn).toBe('2027-01-14');
  });

  it.each<[string, unknown]>([
    ['no day at all', undefined],
    ['a day that doesn’t exist', '2027-02-30'],
    ['an amount', { paidOn: today, amount: 100 }],
  ])('refuses %s', async (_, sent) => {
    const { id, updatedAt } = await issued();
    const body = typeof sent === 'object' ? { ...sent, updatedAt } : { paidOn: sent, updatedAt };
    const res = await request('POST', `/invoices/${id}/payment`, 'johan', body);
    expect(res.statusCode).toBe(422);
    expect((await one(id)).status).toBe('open');
  });

  it('can be corrected and undone, and then it’s open or overdue as before', async () => {
    const invoice = await paid();
    const corrected = await ok<Invoice>(pay(invoice, '2027-01-11', 'astrid'));
    expect(corrected).toMatchObject({ paidOn: '2027-01-11', paidBy: 'Astrid Lindqvist' });
    const undone = await ok<Invoice>(pay(corrected, null));
    expect(undone).toMatchObject({ status: 'open', paidOn: null, paidBy: null });
    await app.setClock(now + 40 * day);
    expect((await one(invoice.id)).status).toBe('overdue');
  });

  it('happens only for the version the person saw, and never to a draft', async () => {
    const invoice = await issued();
    await ok(pay(invoice, '2027-01-12'));
    expect(refusal(await pay(invoice, '2027-01-11', 'astrid'))).toEqual([409, 'CHANGED_MEANWHILE']);
    expect((await one(invoice.id)).paidOn).toBe('2027-01-12');
    expect(refusal(await pay(await draft()))).toEqual([409, 'CHANGED_MEANWHILE']);
    const gone = { id: randomUUID(), updatedAt: invoice.updatedAt };
    expect((await pay(gone)).statusCode).toBe(404);
  });

  it('is written to the security log each time, and so is undoing it (LOG-1, LOG-2)', async () => {
    const invoice = await issued();
    const entered = await t.storedDuring('invoice_paid', async () => {
      await pay(invoice, '2099-01-01');
      await ok(pay(invoice, '2027-01-12'));
      await pay(invoice, '2027-01-12');
    });
    const undone = await t.storedDuring('invoice_unpaid', async () =>
      ok(pay(await one(invoice.id), null, 'astrid')),
    );
    for (const [events, who] of [
      [entered, app.people.johan],
      [undone, app.people.astrid],
    ] as const) {
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        outcome: 'succeeded',
        userId: who.id,
        companyId: app.companyIds[swedish],
        details: { documentId: invoice.id },
      });
    }
  });
});

describe('cancelling (§6)', () => {
  it('needs a code confirmed on this session in the last five minutes (ADM-2)', async () => {
    const invoice = await issued();
    const asked = await t.storedDuring('reauth_required', async () => {
      expect(refusal(await cancel(invoice))).toEqual([403, 'REAUTH_REQUIRED']);
    });
    expect(asked).toHaveLength(1);
    expect(await one(invoice.id)).toEqual(invoice);
    await t.reauthenticate(swedish, app.session.astrid, app.people.astrid);
    t.clock.now += 5 * 60_000;
    expect(refusal(await cancel(invoice))).toEqual([403, 'REAUTH_REQUIRED']);
    t.clock.now -= 1;
    expect((await cancel(invoice)).statusCode).toBe(201);
  });

  it('makes an invoice of its own: the next number, today, and every amount below zero', async () => {
    const lines = [
      line({ quantity: 7500, unitPrice: 110_000 }),
      line({ quantity: 2000, unit: 'piece', unitPrice: 19_900, vatRate: 'food' }),
      line({ description: 'Skydd', quantity: 1000, unitPrice: 5000 }),
      line({ description: 'Rabatt', quantity: 1000, unitPrice: -5000 }),
    ];
    const original = await issued({ lines, reference: 'Villa 12', text: 'Betala på Hamngatan.' });
    await app.setClock(now + 3 * day);
    const cancellation = await cancelled(original);
    expect(cancellation).toMatchObject({
      status: 'cancellation',
      number: 'F-2027-0002',
      issuedOn: '2027-01-16',
      cancels: { id: original.id, number: 'F-2027-0001', issuedOn: today },
      cancelledBy: null,
      // SPEC-jurisdiction's example the other way round: SEK −10,734.38.
      totals: {
        perRate: [
          { basisPoints: 2500, net: -825_000, vat: -206_250 },
          { basisPoints: 600, net: -39_800, vat: -2388 },
        ],
        net: -864_800,
        vat: -208_638,
        total: -1_073_438,
      },
      // The original's customer, days, rates and reference.
      customer: { id: lindholm },
      buyer: original.buyer,
      supplyFrom: '2027-01-11',
      supplyTo: '2027-01-12',
      reference: 'Villa 12',
      language: 'sv',
      notes: original.notes,
      // It asks nobody to pay, and says nothing about how.
      dueOn: null,
      text: null,
      quote: null,
      confirmed: null,
      seller: {
        name: 'Nordvik & Lund AB',
        vatNumber: 'SE559123456101',
        bank: { bankgiro: null, plusgiro: null, iban: null, bic: null },
      },
      issuedBy: 'Astrid Lindqvist',
      createdBy: 'Astrid Lindqvist',
      // Nothing was paid, so there's nothing to give back.
      paidOn: null,
      paymentDays: null,
    });
    expect(
      cancellation.lines.map(({ quantity, unitPrice, net }) => [quantity, unitPrice, net]),
    ).toEqual([
      [7500, -110_000, -825_000],
      [2000, -19_900, -39_800],
      [1000, -5000, -5000],
      [1000, 5000, 5000],
    ]);
    // The other one stays as it was, and says what cancelled it.
    const { updatedAt } = await one(original.id);
    expect(await one(original.id)).toEqual({
      ...original,
      status: 'cancelled',
      cancelledBy: { id: cancellation.id, number: 'F-2027-0002' },
      paymentDays: null,
      updatedAt,
    });
  });

  it('never writes minus zero: a line that costs nothing stays at zero', async () => {
    const free = line({ description: 'Gratis', unitPrice: 0 });
    const cancellation = await cancelled(await issued({ lines: [line(), free] }));
    expect(Object.is(cancellation.lines[1]?.unitPrice, 0)).toBe(true);
    expect(Object.is(cancellation.lines[1]?.net, 0)).toBe(true);
  });

  it('is kept as long as the law asks from its own date, with the seller sealed (DB-3, DB-5)', async () => {
    const original = await issued();
    await app.setClock(Date.parse('2028-02-01T09:00:00.000Z'));
    const cancellation = await cancelled(original);
    expect(cancellation.number).toBe('F-2028-0001');
    const [first, second] = [await rowOf(original.id), await rowOf(cancellation.id)];
    expect([first.keepUntil, second.keepUntil]).toEqual(['2035-12-31', '2036-12-31']);
    const stored = JSON.stringify(second);
    for (const secret of ['559123', '991-2346']) expect(stored, secret).not.toContain(secret);
  });

  it('is a Stornorechnung in Germany, and never a Gutschrift, down to its PDF', async () => {
    const original = await issued(
      { customerId: hansen, language: 'de', paymentTermsDays: 14 },
      'katrin',
    );
    const cancellation = await cancelled(original, 'katrin');
    expect(cancellation.number).toBe('RE-2027-0002');
    const res = await request('GET', `/invoices/${cancellation.id}/pdf`, 'katrin');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('Stornorechnung');
    const { text } = readPdf(res.rawPayload);
    expect(text).toContain('Stornorechnung');
    expect(text).toContain('RE-2027-0001 vom 13. Januar 2027');
    expect(text).not.toMatch(/Gutschrift|IBAN|Fällig|DE89/);
  });

  it('has a file name without a space, which not every system takes', async () => {
    const cancellation = await cancelled(await issued({ language: 'en' }));
    const res = await request('GET', `/invoices/${cancellation.id}/pdf`, 'astrid');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="Cancellation-invoice-F-2027-0002.pdf"',
    );
  });

  it('happens once, however many ask at once, and never to a cancellation', async () => {
    const original = await issued();
    await freshCode();
    const answers = await Promise.all(Array.from({ length: 5 }, () => cancel(original)));
    const codes = answers.map((res) => res.statusCode).sort();
    expect(codes).toEqual([201, 409, 409, 409, 409]);
    for (const res of answers.filter(({ statusCode }) => statusCode === 409)) {
      expect(errorOf(res).code).toBe('ALREADY_CANCELLED');
    }
    const made = answers.find((res) => res.statusCode === 201)?.json<Invoice>();
    if (made === undefined) throw new Error('nothing was cancelled');
    expect(refusal(await cancel(made))).toEqual([409, 'ALREADY_CANCELLED']);
    expect(refusal(await cancel(await one(original.id)))).toEqual([409, 'ALREADY_CANCELLED']);
    // No number was used up by the ones turned away.
    expect((await issued()).number).toBe('F-2027-0003');
  });

  it('refuses a draft, an older version and one that isn’t there', async () => {
    const [original, waiting] = [await issued(), await draft()];
    await freshCode();
    expect(refusal(await cancel(waiting))).toEqual([409, 'CHANGED_MEANWHILE']);
    // Someone entered a payment while the question was open.
    await ok(pay(original));
    expect(refusal(await cancel(original))).toEqual([409, 'CHANGED_MEANWHILE']);
    const gone = { id: randomUUID(), updatedAt: original.updatedAt };
    expect((await cancel(gone)).statusCode).toBe(404);
    expect(await t.db.$count(invoices)).toBe(2);
  });

  it('leaves no gap and no half cancellation when it fails after taking the number', async () => {
    const original = await issued();
    const cancellations = createCancellations({
      cipher: createFieldCipher(t.config.dataKey),
      transaction: (companyId, act) =>
        companyTransaction(t.db)(companyId, async (scope, record) => {
          await act(scope, record);
          throw new Error('the connection is gone');
        }),
    });
    const at = { basedOn: new Date(original.updatedAt), now: new Date(t.clock.now) };
    const failing = cancellations.cancel(
      app.companyIds[swedish],
      app.people.astrid.id,
      original.id,
      at,
    );
    await expect(failing).rejects.toThrow('the connection is gone');
    expect(await one(original.id)).toEqual(original);
    expect(await t.db.$count(invoiceLines)).toBe(1);
    const [counter] = await t.db.select().from(documentCounters);
    expect(counter?.last).toBe(1);
    expect((await cancelled(original)).number).toBe('F-2027-0002');
  });

  it('is written to the security log once, naming the invoice by its ID (LOG-1, LOG-2)', async () => {
    const original = await issued();
    const events = await t.storedDuring('invoice_cancelled', async () => {
      await cancel(original);
      await cancelled(original);
      await cancel(original);
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      outcome: 'succeeded',
      userId: app.people.astrid.id,
      companyId: app.companyIds[swedish],
      details: { documentId: original.id },
    });
  });

  it('works for a customer who has been deleted since', async () => {
    const original = await issued();
    await t.db.delete(customers).where(eq(customers.id, lindholm));
    expect(await cancelled(await one(original.id))).toMatchObject({
      customer: null,
      buyer: { name: 'Lindholm Bygg AB' },
    });
  });

  it('frees the quote, which can become an invoice again (§3)', async () => {
    const { supplyFrom, supplyTo, paymentTermsDays, ...details } = input();
    expect([supplyFrom, supplyTo, paymentTermsDays]).toHaveLength(3);
    const made = await ok<Quote>(
      request('POST', '/quotes', 'johan', { ...details, validUntil: '2027-02-12' }),
    );
    const seen = { updatedAt: made.updatedAt, total: made.totals?.total };
    await ok(request('POST', `/quotes/${made.id}/send`, 'johan', seen));
    await ok(
      request('POST', `/quotes/${made.id}/answer`, 'johan', { from: 'sent', to: 'accepted' }),
    );
    const toInvoice = () => request('POST', `/quotes/${made.id}/invoice`, 'johan');
    const first = await ok<Invoice>(toInvoice());
    const saved = await ok<Invoice>(
      request('PUT', `/invoices/${first.id}`, 'johan', { ...input(), updatedAt: first.updatedAt }),
    );
    const original = await issue(saved);
    expect((await toInvoice()).statusCode).toBe(409);
    await cancelled(original);
    expect((await ok<Quote>(request('GET', `/quotes/${made.id}`, 'johan'))).invoice).toBeNull();
    expect((await ok<Invoice>(toInvoice())).quote?.id).toBe(made.id);
  });

  it('starts the corrected one with “Copy to a new draft”, for the same days', async () => {
    const original = await issued({ reference: 'Villa 12' });
    const cancellation = await cancelled(original);
    const copy = (id: string) => request('POST', `/invoices/${id}/copy`, 'johan');
    expect(await ok<Invoice>(copy(original.id))).toMatchObject({
      status: 'draft',
      reference: 'Villa 12',
      supplyFrom: '2027-01-11',
      supplyTo: '2027-01-12',
      lines: [{ unitPrice: 85_000 }],
      cancels: null,
      cancelledBy: null,
    });
    // The cancellation's own lines are below zero: nobody means to copy those.
    expect(refusal(await copy(cancellation.id))).toEqual([409, 'ALREADY_CANCELLED']);
  });

  it('takes the invoice out of what counts towards the small-business limit (§5)', async () => {
    await app.setProfile(swedish, { smallBusinessExempt: true });
    const worth = (kronor: number) => ({
      lines: [line({ quantity: 1000, unitPrice: kronor * 100 })],
    });
    const wrong = await issued(worth(100_000));
    const next = await draft(worth(40_000));
    const overLimit = async () =>
      (await ok<InvoiceReview>(request('GET', `/invoices/${next.id}/review`, 'johan'))).overLimit;
    expect(await overLimit()).toMatchObject({ invoiced: 14_000_000 });
    await cancelled(wrong);
    expect(await overLimit()).toBeNull();
    await app.setProfile(swedish, { smallBusinessExempt: false });
  });
});

describe('a cancelled invoice that was paid (§6)', () => {
  it('keeps its payment, and the cancellation is to be repaid until the day it was', async () => {
    const original = await paid();
    await app.setClock(now + 2 * day);
    const cancellation = await cancelled(original);
    expect(await one(original.id)).toMatchObject({
      status: 'cancelled',
      paidOn: today,
      paidBy: 'Johan Ek',
    });
    expect(cancellation).toMatchObject({
      status: 'to-repay',
      paidOn: null,
      // The money can't go back before it came.
      paymentDays: { from: today, to: '2027-01-15' },
    });
    expect((await pay(cancellation, '2027-01-12')).statusCode).toBe(422);
    const repaid = await ok<Invoice>(pay(cancellation, '2027-01-14'));
    expect(repaid).toMatchObject({
      status: 'cancellation',
      paidOn: '2027-01-14',
      paidBy: 'Johan Ek',
    });
    const undone = await ok<Invoice>(pay(repaid, null));
    expect(undone).toMatchObject({ status: 'to-repay', paidOn: null, paidBy: null });
  });

  it('can’t have its own payment changed any more, nor a repayment of what was never paid', async () => {
    const original = await paid();
    await cancelled(original);
    const after = await one(original.id);
    expect(refusal(await pay(after, null))).toEqual([409, 'ALREADY_CANCELLED']);
    const unpaid = await cancelled(await issued());
    expect(refusal(await pay(unpaid))).toEqual([409, 'CHANGED_MEANWHILE']);
  });

  it('has events of its own in the security log', async () => {
    const cancellation = await cancelled(await paid());
    const repaid = await t.storedDuring('invoice_repaid', () => ok(pay(cancellation)));
    const undone = await t.storedDuring('invoice_repayment_undone', async () =>
      ok(pay(await one(cancellation.id), null)),
    );
    for (const [event, ...more] of [repaid, undone]) {
      expect(more).toEqual([]);
      expect(event).toMatchObject({ details: { documentId: cancellation.id } });
    }
  });
});

it('shows every invoice under one status of the list, and all of them without one', async () => {
  const overdue = await issued({ paymentTermsDays: 0 });
  await app.setClock(now + day);
  const open = await issued();
  const waiting = await draft();
  const settled = await paid();
  const [unpaid, wasPaid] = [await issued(), await paid()];
  const [cancellation, toRepay] = [await cancelled(unpaid), await cancelled(wasPaid)];
  const returned = await paid();
  const repaid = await ok<Invoice>(pay(await cancelled(returned), '2027-01-14'));

  const expected: Record<ShownInvoiceStatus, Invoice[]> = {
    draft: [waiting],
    open: [open],
    overdue: [overdue],
    paid: [settled],
    cancelled: [unpaid, wasPaid, returned],
    'to-repay': [toRepay],
    cancellation: [cancellation, repaid],
  };
  for (const [status, those] of Object.entries(expected)) {
    const page = await list(status as ShownInvoiceStatus);
    expect(page.items.map(({ id }) => id).sort(), status).toEqual(those.map(({ id }) => id).sort());
    expect(new Set(page.items.map((item) => item.status))).toEqual(new Set([status]));
    expect(page.total).toBe(those.length);
  }
  const all = Object.values(expected).flat();
  expect((await list(null)).total).toBe(all.length);
  expect((await list('cancellation')).items[0]?.total).toBeLessThan(0);
});

describe('telling people an invoice is overdue (§6, §12)', () => {
  const told = () =>
    t.db
      .select({
        userId: notifications.userId,
        type: notifications.type,
        subjectId: notifications.subjectId,
        actorUserId: notifications.actorUserId,
        params: notifications.params,
      })
      .from(notifications)
      .orderBy(asc(notifications.userId));
  /** The night after the 14th in both countries: 02:15 on the 15th. */
  const night = (n: number) => new Date(Date.parse('2027-01-14T01:15:00.000Z') + n * day);

  it('tells Owners and Managers once, the first night after the due date', async () => {
    const invoice = await issued({ paymentTermsDays: 1 });
    expect(invoice.dueOn).toBe('2027-01-14');
    expect(await notifyOverdueInvoices(t.db, night(0))).toBe(0);
    expect(await told()).toEqual([]);

    expect(await notifyOverdueInvoices(t.db, night(1))).toBe(1);
    const expected = [app.people.astrid.id, app.people.johan.id].sort().map((userId) => ({
      userId,
      type: 'invoice.overdue',
      subjectId: invoice.id,
      actorUserId: null,
      // Nothing about it: its number is looked up with the reader's own rights.
      params: {},
    }));
    expect(await told()).toEqual(expected);

    expect(await notifyOverdueInvoices(t.db, night(2))).toBe(0);
    expect(await told()).toEqual(expected);
    // The version stays: a page that's open can still mark it as paid.
    expect((await one(invoice.id)).updatedAt).toBe(invoice.updatedAt);
  });

  it('is by the company’s own day: a night the job runs late doesn’t call today’s overdue', async () => {
    await issued({ paymentTermsDays: 1 });
    // 23:30 in Stockholm on the due date itself, and half an hour into the next day.
    expect(await notifyOverdueInvoices(t.db, new Date('2027-01-14T22:30:00.000Z'))).toBe(0);
    expect(await notifyOverdueInvoices(t.db, new Date('2027-01-14T23:30:00.000Z'))).toBe(1);
  });

  it('leaves drafts, paid and cancelled invoices and cancellations alone', async () => {
    const soon = { paymentTermsDays: 0 };
    await draft(soon);
    await paid(soon);
    await cancelled(await issued(soon));
    expect(await notifyOverdueInvoices(t.db, night(3))).toBe(0);
    expect(await told()).toEqual([]);
  });

  it('tells each company’s own people about its own, and nobody who has left', async () => {
    const mine = await issued({ paymentTermsDays: 0 });
    const theirs = await issued(
      { customerId: hansen, language: 'de', paymentTermsDays: 0 },
      'katrin',
    );
    const johan = eq(memberships.userId, app.people.johan.id);
    await t.db.update(memberships).set({ status: 'disabled' }).where(johan);
    expect(await notifyOverdueInvoices(t.db, night(1))).toBe(2);
    await t.db.update(memberships).set({ status: 'active' }).where(johan);
    const sent = (await told()).map(({ userId, subjectId }) => [userId, subjectId]);
    expect(sent.sort()).toEqual(
      [
        [app.people.astrid.id, mine.id],
        [app.people.katrin.id, theirs.id],
      ].sort(),
    );
  });

  it('shows the number to who may open it, and no more to anyone else', async () => {
    const invoice = await issued({ paymentTermsDays: 0 });
    await notifyOverdueInvoices(t.db, night(1));
    await app.setClock(night(1).getTime());
    const seenBy = async (who: Who) =>
      (await ok<NotificationPage>(request('GET', '/notifications', who))).items;
    expect(await seenBy('johan')).toMatchObject([
      {
        type: 'invoice.overdue',
        actor: null,
        subject: { label: 'F-2027-0001', path: `/invoices/${invoice.id}` },
      },
    ]);
    expect(await seenBy('layla')).toEqual([]);
    // Someone who's no longer a Manager keeps the line, without what it was about.
    const johan = eq(memberships.userId, app.people.johan.id);
    await t.db.update(memberships).set({ role: 'employee' }).where(johan);
    const after = await seenBy('johan');
    await t.db.update(memberships).set({ role: 'manager' }).where(johan);
    expect(after).toHaveLength(1);
    expect(JSON.stringify(after)).not.toContain('F-2027');
  });
});

it('keeps names, dates of payment and amounts out of the logs (LOG-2)', async () => {
  const original = await paid({
    lines: [line({ description: 'Hemlig rådgivning', unitPrice: 123_457 })],
    reference: 'Hemlig referens',
  });
  const cancellation = await cancelled(original);
  await pay(cancellation, '2027-01-01');
  await ok(pay(cancellation));
  await cancel(original);
  await notifyOverdueInvoices(t.db, new Date(now + 90 * day));
  const events = ['invoice_paid', 'invoice_cancelled', 'invoice_repaid', 'access_denied'];
  const stored = await Promise.all(events.map((name) => t.stored(name)));
  const logged = t.logText() + JSON.stringify(stored.flat().map(({ details }) => details));
  for (const secret of [
    'Hemlig',
    'Lindholm',
    '123457',
    '925928',
    '991-2346',
    'F-2027',
    '2027-01-01',
  ]) {
    expect(logged, secret).not.toContain(secret);
  }
});
