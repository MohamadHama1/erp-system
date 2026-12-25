// The database's own lock on issued invoices (SPEC-sales §8, T43): the triggers of migrations 0022
// to 0024 refuse every change to what an issued invoice prints and to its lines, whatever code asks
// for it. These tests write to the tables directly, past the app's own checks. Everyone here is made up.
import { randomUUID } from 'node:crypto';
import { eq, getTableColumns } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createIdentityApp, type IdentityApp } from '../../../../tests/setup/identity-app.ts';
import { customers, invoiceLines, invoices, quotes, users } from '../../db/schema/index.ts';

let t: IdentityApp;
let companyId: string;
let otherCompany: string;
let person: string;
let other: string;
let customer: string;
let quote: string;
const at = new Date('2027-01-13T09:00:00.000Z');
const address = { street: 'Kajgatan 4', street2: null, postalCode: '211 19', city: 'Malmö' };

const issuedCopy = {
  number: 'F-2027-0001',
  seller: 'sealed',
  buyerName: 'Lindholm Bygg AB',
  buyerAddress: { ...address, country: 'SE' },
  notes: ['Godkänd för F-skatt'],
  smallBusinessExempt: false,
  vatPerRate: [{ basisPoints: 2500, net: 100, vat: 25 }],
  net: 100,
  vat: 25,
  total: 125,
  dueOn: '2027-02-12',
  keepUntil: '2035-12-31',
  pdfFile: '22222222-2222-4222-8222-222222222222.enc',
  pdfSha256: 'ab'.repeat(32),
} satisfies Partial<typeof invoices.$inferInsert>;

/** An invoice with one line. An issued one gets its number last, as the app does it. */
async function invoice({
  issued,
  pdf = true,
}: {
  issued: boolean;
  pdf?: boolean;
}): Promise<string> {
  const id = randomUUID();
  await t.db.insert(invoices).values({
    id,
    companyId,
    customerId: customer,
    quoteId: quote,
    datedOn: '2027-01-13',
    supplyFrom: '2027-01-11',
    supplyTo: '2027-01-12',
    paymentTermsDays: 30,
    reference: 'Villa 12',
    text: 'Tack!',
    language: 'sv',
    createdBy: person,
    issuedBy: issued ? person : null,
    createdAt: at,
    updatedAt: at,
  });
  await t.db.insert(invoiceLines).values(line(id, 0));
  if (issued) {
    const copy = { ...issuedCopy, ...(pdf ? {} : { pdfFile: null, pdfSha256: null }) };
    await t.db.update(invoices).set(copy).where(eq(invoices.id, id));
  }
  return id;
}
const line = (invoiceId: string, position: number) => ({
  id: randomUUID(),
  companyId,
  invoiceId,
  position,
  description: 'Konsulttimmar',
  quantity: 1000,
  unit: 'hour' as const,
  unitPrice: 100,
  vatRate: 'standard' as const,
  basisPoints: 2500,
  net: 100,
});
const change = (id: string, values: Partial<typeof invoices.$inferInsert>) =>
  t.db.update(invoices).set(values).where(eq(invoices.id, id));
const stored = async (id: string) =>
  (await t.db.select().from(invoices).where(eq(invoices.id, id)))[0];
const locked = { cause: { code: 'ER_SIGNAL_EXCEPTION' } };

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  companyId = await t.addCompany('nordvik-lund', 'Nordvik & Lund AB');
  otherCompany = await t.addCompany('annat-bolag', 'Annat Bolag AB');
  person = (await t.addPerson('Johan Ek', 'johan@nordvik-lund.example')).id;
  other = (await t.addPerson('Astrid Lindqvist', 'astrid@nordvik-lund.example')).id;
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await t.db.delete(invoices);
  await t.db.delete(quotes);
  await t.db.delete(customers);
  customer = randomUUID();
  await t.db.insert(customers).values({
    id: customer,
    companyId,
    kind: 'company',
    name: 'Lindholm Bygg AB',
    country: 'SE',
    createdAt: at,
    updatedAt: at,
  });
  quote = randomUUID();
  await t.db.insert(quotes).values({
    id: quote,
    companyId,
    status: 'accepted',
    datedOn: '2027-01-02',
    language: 'sv',
    createdAt: at,
    updatedAt: at,
  });
});

/** Another value for every column that never changes again. */
const changes = {
  kind: 'cancellation',
  cancelsInvoiceId: () => randomUUID(),
  cancelsNumber: 'F-2026-0009',
  cancelsDatedOn: '2026-12-01',
  id: '11111111-1111-4111-8111-111111111111',
  companyId: () => otherCompany,
  customerId: () => randomUUID(),
  quoteId: () => randomUUID(),
  datedOn: '2027-01-12',
  supplyFrom: '2027-01-10',
  supplyTo: null,
  paymentTermsDays: 60,
  dueOn: '2027-03-14',
  reference: 'villa 12',
  text: 'Tack! ',
  language: 'en',
  number: 'f-2027-0001',
  seller: 'Sealed',
  buyerName: 'Lindholm Bygg Ab',
  buyerAddress: { ...issuedCopy.buyerAddress, city: 'Malmo' },
  notes: [],
  smallBusinessExempt: true,
  vatPerRate: [],
  net: 99,
  vat: 26,
  total: 0,
  confirmed: 'foreign-vat',
  keepUntil: '2027-01-14',
  pdfFile: '33333333-3333-4333-8333-333333333333.enc',
  pdfSha256: 'AB'.repeat(32),
  createdBy: () => other,
  issuedBy: () => other,
  createdAt: new Date(at.getTime() + 1),
} satisfies Record<Exclude<keyof typeof invoices.$inferInsert, keyof typeof payment>, unknown>;
/** What isn't printed, and says how it goes on from there (§6). */
const payment = {
  paidOn: '2027-01-20',
  repaidOn: '2027-01-21',
  paidBy: () => other,
  overdueNotifiedAt: new Date(at.getTime() + 2),
  updatedAt: new Date(at.getTime() + 3),
};

describe('an issued invoice', () => {
  it('has a test for every column', () => {
    const tested = [...Object.keys(changes), ...Object.keys(payment)];
    expect(tested.sort()).toEqual(Object.keys(getTableColumns(invoices)).sort());
  });

  it('can be paid, and that can be undone, as often as it takes (§6)', async () => {
    const id = await invoice({ issued: true });
    const before = await stored(id);
    await change(id, { ...payment, paidBy: other });
    expect(await stored(id)).toEqual({ ...before, ...payment, paidBy: other });
    await change(id, { paidOn: null, repaidOn: null, paidBy: null });
    expect(await stored(id)).toMatchObject({ number: 'F-2027-0001', paidOn: null, paidBy: null });
  });

  it('that cancels another keeps saying which, and can only lose the link to it (§6, §11)', async () => {
    const original = await invoice({ issued: true });
    const id = randomUUID();
    const names = { cancelsNumber: 'F-2027-0001', cancelsDatedOn: '2027-01-13' };
    await t.db.insert(invoices).values({
      id,
      companyId,
      kind: 'cancellation',
      cancelsInvoiceId: original,
      ...names,
      datedOn: '2027-01-14',
      paymentTermsDays: 30,
      language: 'sv',
      createdAt: at,
      updatedAt: at,
    });
    await change(id, { ...issuedCopy, number: 'F-2027-0002', dueOn: null });
    for (const over of [{ cancelsNumber: null }, { cancelsDatedOn: null }, { kind: 'invoice' }]) {
      await expect(change(id, over as { kind: 'invoice' })).rejects.toMatchObject(locked);
    }
    // The second one for the same invoice is refused by the unique link.
    const second = t.db.insert(invoices).values({
      id: randomUUID(),
      companyId,
      kind: 'cancellation',
      cancelsInvoiceId: original,
      datedOn: '2027-01-14',
      paymentTermsDays: 30,
      language: 'sv',
      createdAt: at,
      updatedAt: at,
    });
    await expect(second).rejects.toMatchObject({ cause: { code: 'ER_DUP_ENTRY' } });
    // The invoice's own time is over first, when it was cancelled in a later year.
    await t.db.delete(invoices).where(eq(invoices.id, original));
    expect(await stored(id)).toMatchObject({
      kind: 'cancellation',
      cancelsInvoiceId: null,
      ...names,
    });
  });

  it.each(Object.entries(changes))('keeps its %s', async (column, to) => {
    const id = await invoice({ issued: true });
    const before = await stored(id);
    const value: unknown = typeof to === 'function' ? to() : to;
    await expect(change(id, { [column]: value })).rejects.toMatchObject(locked);
    expect(await stored(id)).toEqual(before);
  });

  it('gets its PDF once, which then can’t be taken away or changed (§9)', async () => {
    const id = await invoice({ issued: true, pdf: false });
    const { pdfFile, pdfSha256 } = issuedCopy;
    // Nothing else comes along with it.
    await expect(change(id, { pdfFile, pdfSha256, total: 1 })).rejects.toMatchObject(locked);
    await change(id, { pdfFile, pdfSha256 });
    expect(await stored(id)).toMatchObject({ pdfFile, pdfSha256 });
    await expect(change(id, { pdfFile: null })).rejects.toMatchObject(locked);
    await expect(change(id, { pdfSha256: null })).rejects.toMatchObject(locked);
  });

  it('can’t become a draft again', async () => {
    const id = await invoice({ issued: true });
    await expect(change(id, { number: null })).rejects.toMatchObject(locked);
  });

  it('keeps its lines: none changes, goes, comes or moves', async () => {
    const id = await invoice({ issued: true });
    const theirs = eq(invoiceLines.invoiceId, id);
    await expect(t.db.update(invoiceLines).set({ net: 1 }).where(theirs)).rejects.toMatchObject(
      locked,
    );
    await expect(t.db.delete(invoiceLines).where(theirs)).rejects.toMatchObject(locked);
    await expect(t.db.insert(invoiceLines).values(line(id, 1))).rejects.toMatchObject(locked);
    const draft = randomUUID();
    await t.db.insert(invoices).values({
      id: draft,
      companyId,
      datedOn: '2027-01-13',
      paymentTermsDays: 30,
      language: 'sv',
      createdAt: at,
      updatedAt: at,
    });
    await t.db.insert(invoiceLines).values(line(draft, 1));
    const moved = t.db
      .update(invoiceLines)
      .set({ invoiceId: id })
      .where(eq(invoiceLines.invoiceId, draft));
    await expect(moved).rejects.toMatchObject(locked);
    expect(await t.db.$count(invoiceLines, theirs)).toBe(1);
  });

  it('lets go of a deleted customer, quote or person, and is changed in no other way', async () => {
    const id = await invoice({ issued: true });
    const before = await stored(id);
    await change(id, { customerId: null, updatedAt: new Date(at.getTime() + 5) });
    await t.db.delete(quotes);
    await t.db.delete(users).where(eq(users.id, person));
    expect(await stored(id)).toEqual({
      ...before,
      customerId: null,
      quoteId: null,
      createdBy: null,
      issuedBy: null,
      updatedAt: new Date(at.getTime() + 5),
    });
    person = (await t.addPerson('Johan Ek', 'johan@nordvik-lund.example')).id;
  });

  it('can be deleted whole, when its time is over', async () => {
    const id = await invoice({ issued: true });
    await t.db.delete(invoices).where(eq(invoices.id, id));
    expect(await t.db.$count(invoiceLines)).toBe(0);
  });
});

it('leaves a draft as free as any other row', async () => {
  const id = await invoice({ issued: false });
  await change(id, { reference: null, supplyTo: '2027-01-13' });
  await t.db.update(invoiceLines).set({ net: 5 });
  await t.db.insert(invoiceLines).values(line(id, 1));
  await t.db.delete(invoiceLines).where(eq(invoiceLines.position, 0));
  expect(await t.db.$count(invoiceLines)).toBe(1);
});
