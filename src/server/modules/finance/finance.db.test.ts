// Expenses against the test database (SPEC-finance §3 to §7, §9, §10, §15, §16, T50): who may enter,
// approve and pay back what, for every role; the fields' 422s (INP-1) and VAT worked out here (INP-4);
// two people at once; the receipt's whole path with hostile files (INP-5, RATE-1); the list and its
// sums; who hears what; the locked country; the nightly deletion; and no supplier in the logs (LOG-2).
// The cross-company half is tests/tenancy.db.test.ts, and export and deletion are in
// personal-data.db.test.ts. Everyone here is made up.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  exifWithGps,
  gpsMarker,
  jpegFixture,
  jpegSized,
  jpegWith,
  makePng,
} from '../../../../tests/fixtures/images.ts';
import { makePdf } from '../../../../tests/fixtures/pdfs.ts';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import {
  maxReceiptBytes,
  type Expense,
  type ExpenseBasis,
  type ExpenseInput,
  type ExpensePage,
  type ExpenseSearch,
} from '../../../shared/finance/expense.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';
import type { NotificationPage } from '../../../shared/notifications/types.ts';
import {
  companies,
  companyProfiles,
  expenses,
  memberships,
  notifications,
  rateLimitCounters,
} from '../../db/schema/index.ts';
import { deleteOrphanUploads } from '../../jobs/retention.ts';
import { maxCompanyReceiptBytes } from './expenses.ts';
import { deleteExpiredExpenses } from './retention.ts';
import { receiptUploads } from './routes.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;
/** A Saturday, 11:00 in Stockholm. */
const now = Date.parse('2026-12-26T10:00:00.000Z');
const hour = 60 * 60_000;

const cast = {
  astrid: ['Astrid Lindqvist', 'owner'],
  olof: ['Olof Nordvik', 'owner'],
  johan: ['Johan Ek', 'manager'],
  sara: ['Sara Holm', 'manager'],
  layla: ['Layla Haddad', 'employee'],
  elin: ['Elin Sandberg', 'employee'],
} as const satisfies Record<string, readonly [string, SessionRole]>;
type Who = keyof typeof cast;
const everyone = Object.keys(cast) as Who[];

let t: IdentityApp;
let companyId: string;
let storageDir: string;
const people = {} as Record<Who, Person>;
/** Their memberships' IDs, which name people in the API. */
const member = {} as Record<Who, string>;
const session = {} as Record<Who, string>;

const setMember = (who: Who, change: { role?: SessionRole; status?: 'active' | 'disabled' }) =>
  t.db.update(memberships).set(change).where(eq(memberships.id, member[who]));

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), 'erp-receipts-'));
  t = await createIdentityApp({ storageDir, databaseLimits: true });
  await t.reset();
  companyId = await t.addCompany(workspace, 'Nordvik & Lund AB');
  for (const who of everyone) {
    const [name, role] = cast[who];
    people[who] = await t.addPerson(name, `${who}@nordvik-lund.example`);
    member[who] = await t.addMember(companyId, people[who].id, role);
    session[who] = await t.signIn(workspace, people[who]);
  }
});

afterAll(async () => {
  await t.close();
  await rm(storageDir, { recursive: true, force: true });
});

const files = () => {
  const folder = join(storageDir, 'uploads', 'finance', companyId);
  return existsSync(folder) ? readdirSync(folder) : [];
};
const pathOf = (file: string) => join(storageDir, 'uploads', 'finance', companyId, file);

const clockTo = (at: number) => t.clockTo(at);

beforeEach(async () => {
  await clockTo(now);
  await t.db.delete(notifications);
  await t.db.delete(expenses);
  await t.db.delete(companyProfiles);
  await t.db.delete(rateLimitCounters);
  await t.db.update(companies).set({ country: 'SE' }).where(eq(companies.id, companyId));
  await rm(join(storageDir, 'uploads'), { recursive: true, force: true });
  for (const who of everyone) await setMember(who, { role: cast[who][1], status: 'active' });
});

const ask = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, who: Who, payload?: object) =>
  t.request(method, `${api}/expenses${path}`, {
    cookies: [session[who]],
    ...(payload === undefined ? {} : { payload }),
  });
const post = (payload: object, who: Who) => ask('POST', '', who, payload);
const get = (id: string, who: Who = 'astrid') => ask('GET', `/${id}`, who);
const seen = async (id: string, who: Who = 'astrid') => (await get(id, who)).json<Expense>();

const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string> } }>().error;
const refusal = (res: LightMyRequestResponse) => [res.statusCode, errorOf(res).code];
const refusedField = (res: LightMyRequestResponse) => [res.statusCode, errorOf(res).fields];

/** 1,250 kr for screws, with 250 kr VAT in it, that the company paid. */
const screws = (change: Partial<ExpenseInput> = {}): ExpenseInput => ({
  spentOn: '2026-12-22',
  supplier: 'Bygghuset i Lund',
  amount: 125_000,
  vatRate: 'standard',
  description: 'Skruv och beslag till hyllorna',
  paidBy: null,
  receiptFrom: null,
  ...change,
});
async function add(who: Who, change: Partial<ExpenseInput> = {}): Promise<Expense> {
  const res = await post(screws(change), who);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Expense>();
}
/** What an Employee paid themselves, waiting for approval. */
const laylas = (change: Partial<ExpenseInput> = {}) =>
  add('layla', { paidBy: member.layla, ...change });

const approve = ({ id, updatedAt }: Expense, who: Who = 'johan') =>
  ask('POST', `/${id}/approve`, who, { updatedAt });
const reject = ({ id, updatedAt }: Expense, reason: string | null, who: Who = 'johan') =>
  ask('POST', `/${id}/reject`, who, { updatedAt, reason });
const cancel = ({ id, updatedAt }: Expense, who: Who = 'johan', reason = 'Fel belopp') =>
  ask('POST', `/${id}/cancel`, who, { updatedAt, reason });
const repay = ({ id, updatedAt }: Expense, who: Who = 'johan', repaidOn = '2026-12-23') =>
  ask('PUT', `/${id}/repayment`, who, { updatedAt, repaidOn });
const undo = ({ id, updatedAt }: Expense, who: Who = 'johan') =>
  ask('DELETE', `/${id}/repayment?updatedAt=${updatedAt}`, who);
const save = (
  { id, updatedAt }: Expense,
  who: Who = 'layla',
  change: Partial<ExpenseInput> = {},
) => {
  // JSON leaves out what's undefined: saving takes no `receiptFrom`.
  const details = { ...screws({ paidBy: member.layla, ...change }), receiptFrom: undefined };
  return ask('PUT', `/${id}`, who, { ...details, updatedAt });
};
const remove = ({ id, updatedAt }: Expense, who: Who = 'layla') =>
  ask('DELETE', `/${id}?updatedAt=${updatedAt}`, who);

const upload = (
  { id, updatedAt }: Pick<Expense, 'id' | 'updatedAt'>,
  body: Buffer,
  who: Who = 'layla',
  contentType = 'image/jpeg',
) =>
  t.request('PUT', `${api}/expenses/${id}/receipt?updatedAt=${updatedAt}`, {
    cookies: [session[who]],
    body,
    contentType,
  });
const receipt = (id: string, who: Who = 'layla') => ask('GET', `/${id}/receipt`, who);
const rowOf = async (id: string) =>
  (await t.db.select().from(expenses).where(eq(expenses.id, id)))[0];

const everything: ExpenseSearch = { search: '', status: null, month: null, person: null, page: 1 };
const search = async (who: Who, filters: Partial<ExpenseSearch> = {}) => {
  const res = await ask('POST', '/search', who, { ...everything, ...filters });
  expect(res.statusCode, res.body).toBe(200);
  return res.json<ExpensePage>();
};
const suppliers = ({ items }: ExpensePage) => items.map(({ supplier }) => supplier);

const setExempt = () =>
  t.db.insert(companyProfiles).values({
    id: randomUUID(),
    companyId,
    paymentTermsDays: 30,
    quoteNumbering: 'O-{0001}',
    invoiceNumbering: 'F-{0001}',
    smallBusinessExempt: true,
    fSkatt: false,
    municipalDays: [],
    directors: [],
    createdAt: new Date(now),
    updatedAt: new Date(now),
  });

describe('entering an expense (§3, §4, §6)', () => {
  it('works the VAT out here, and says who entered it when', async () => {
    const one = await laylas();
    expect(one).toEqual({
      id: one.id,
      spentOn: '2026-12-22',
      supplier: 'Bygghuset i Lund',
      description: 'Skruv och beslag till hyllorna',
      amount: 125_000,
      vat: { basisPoints: 2500, net: 100_000, vat: 25_000 },
      paidBy: { payer: 'person', person: { id: member.layla, name: 'Layla Haddad' } },
      status: 'waiting',
      reason: null,
      enteredBy: { id: member.layla, name: 'Layla Haddad' },
      enteredAt: '2026-12-26T10:00:00.000Z',
      decided: null,
      cancelled: null,
      repaidOn: null,
      repaidBy: null,
      receipt: null,
      actions: ['change', 'delete', 'addReceipt'],
      updatedAt: '2026-12-26T10:00:00.000Z',
    });
    expect((await rowOf(one.id))?.keepUntil).toBeNull();
  });

  it.each<[string, Who, 'themselves' | 'the company' | 'a colleague', Expense['status']]>([
    ['an Employee’s own', 'layla', 'themselves', 'waiting'],
    ['an Employee’s for the company', 'layla', 'the company', 'waiting'],
    ['a Manager’s own', 'johan', 'themselves', 'waiting'],
    ['a Manager’s for the company', 'johan', 'the company', 'approved'],
    ['a Manager’s for a colleague', 'johan', 'a colleague', 'approved'],
    ['an Owner’s own', 'astrid', 'themselves', 'approved'],
    ['an Owner’s for the company', 'astrid', 'the company', 'approved'],
  ])('%s starts as it should', async (_, who, payer, status) => {
    const paidBy = { themselves: member[who], 'the company': null, 'a colleague': member.elin };
    const one = await add(who, { paidBy: paidBy[payer] });
    expect(one.status).toBe(status);
    expect(one.decided?.person?.id).toBe(status === 'approved' ? member[who] : undefined);
    const approvals = await t.stored('expense_approved');
    expect(approvals.filter((event) => event.details?.expenseId === one.id)).toHaveLength(
      status === 'approved' ? 1 : 0,
    );
    expect((await rowOf(one.id))?.keepUntil).toBe(status === 'approved' ? '2034-12-31' : null);
  });

  it('refuses an Employee naming a colleague, and anyone naming someone who isn’t there', async () => {
    const notFound = [422, { 'body.paidBy': 'not-found' }];
    expect(refusedField(await post(screws({ paidBy: member.elin }), 'layla'))).toEqual(notFound);
    expect(refusedField(await post(screws({ paidBy: randomUUID() }), 'astrid'))).toEqual(notFound);
    await setMember('elin', { status: 'disabled' });
    expect(refusedField(await post(screws({ paidBy: member.elin }), 'astrid'))).toEqual([
      422,
      { 'body.paidBy': 'inactive' },
    ]);
    expect(await t.db.$count(expenses)).toBe(0);
  });

  it.each([
    ['a VAT amount', { vatAmount: 1 }],
    ['a negative amount', { amount: -125_000 }],
    ['a percentage', { vatRate: 25 }],
    ['a status', { status: 'approved' }],
    ['somebody else as the one who entered it', { createdBy: 'x' }],
  ])('refuses %s with 422', async (_, change) => {
    expect((await post({ ...screws(), ...change }, 'layla')).statusCode).toBe(422);
    expect(await t.db.$count(expenses)).toBe(0);
  });

  it('stores script, formulas and SQL as plain text, and finds it (INP-2, INP-3)', async () => {
    const supplier = `<img src=x onerror=alert(1)>' OR 1=1 --`;
    const description = `=1+1\n'); DROP TABLE expenses; --`;
    const { id } = await add('astrid', { supplier, description });
    await add('astrid');
    expect(await seen(id)).toMatchObject({ supplier, description });
    expect(suppliers(await search('astrid', { search: `' OR 1=1 --` }))).toEqual([supplier]);
  });

  it('refuses a day in the future, by the company’s own clock, and one too long ago', async () => {
    // 23:30 in London is half past midnight in Stockholm.
    await clockTo(Date.parse('2026-12-26T23:30:00.000Z'));
    expect((await add('layla', { spentOn: '2026-12-27' })).spentOn).toBe('2026-12-27');
    const day = async (spentOn: string) =>
      refusedField(await post(screws({ spentOn, vatRate: null }), 'layla'));
    expect(await day('2026-12-28')).toEqual([422, { 'body.spentOn': 'future' }]);
    expect(await day('2017-12-31')).toEqual([422, { 'body.spentOn': 'too-old' }]);
  });

  it('takes the country’s own rates only, and none with the exemption', async () => {
    await t.db.update(companies).set({ country: 'DE' }).where(eq(companies.id, companyId));
    const notOffered = [422, { 'body.vatRate': 'not-offered' }];
    expect(refusedField(await post(screws({ vatRate: 'food' }), 'layla'))).toEqual(notOffered);
    expect((await add('layla', { amount: 11_900 })).vat).toEqual({
      basisPoints: 1900,
      net: 10_000,
      vat: 1900,
    });
    await setExempt();
    expect(refusedField(await post(screws(), 'layla'))).toEqual(notOffered);
    expect((await add('layla', { vatRate: null })).vat).toBeNull();
  });
});

describe('who sees what (§9, §12)', () => {
  it('is 404 for an Employee who neither entered nor paid it, like one that doesn’t exist', async () => {
    const one = await laylas();
    await upload(one, jpegFixture);
    const { updatedAt } = await seen(one.id);
    const missing = await get(randomUUID(), 'elin');
    for (const res of [
      await get(one.id, 'elin'),
      await receipt(one.id, 'elin'),
      await save({ ...one, updatedAt }, 'elin', { paidBy: null }),
      await remove({ ...one, updatedAt }, 'elin'),
      await upload({ id: one.id, updatedAt }, jpegFixture, 'elin'),
    ]) {
      expect(refusal(res)).toEqual(refusal(missing));
    }
    expect((await seen(one.id)).updatedAt).toBe(updatedAt);
  });

  it('lets an Employee open what somebody else entered that they paid', async () => {
    const one = await add('johan', { paidBy: member.elin });
    expect((await seen(one.id, 'elin')).actions).toEqual([]);
    expect((await get(one.id, 'layla')).statusCode).toBe(404);
  });

  it('tells the form whom they can name, and only themselves for an Employee', async () => {
    await setMember('sara', { status: 'disabled' });
    const basis = async (who: Who) => (await ask('GET', '/basis', who)).json<ExpenseBasis>();
    expect(await basis('layla')).toEqual({
      today: '2026-12-26',
      smallBusinessExempt: false,
      me: member.layla,
      people: [{ id: member.layla, name: 'Layla Haddad', active: true }],
    });
    const all = await basis('johan');
    expect(all.people).toHaveLength(everyone.length);
    expect(all.people.find(({ id }) => id === member.sara)?.active).toBe(false);
  });
});

describe('approving, rejecting and cancelling (§4)', () => {
  it('locks an approved one: nothing about it or its receipt changes any more', async () => {
    const one = await laylas();
    await upload(one, jpegFixture);
    const approved = (await approve(await seen(one.id))).json<Expense>();
    expect(approved).toMatchObject({
      status: 'approved',
      decided: { person: { name: 'Johan Ek' }, at: '2026-12-26T10:00:00.000Z' },
      actions: ['cancel', 'repay'],
    });
    const before = await rowOf(one.id);
    expect(before?.keepUntil).toBe('2034-12-31');
    const locked = [409, 'EXPENSE_LOCKED'];
    expect(refusal(await save(approved, 'layla', { amount: 1 }))).toEqual(locked);
    expect(refusal(await remove(approved))).toEqual(locked);
    expect(refusal(await upload(approved, jpegFixture))).toEqual(locked);
    expect(
      refusal(await ask('DELETE', `/${one.id}/receipt?updatedAt=${approved.updatedAt}`, 'layla')),
    ).toEqual(locked);
    expect(refusal(await approve(approved, 'sara'))).toEqual(locked);
    expect(await rowOf(one.id)).toEqual(before);
    expect(files()).toEqual([before?.receiptFile]);
  });

  it('refuses a Manager deciding about their own money, and logs that', async () => {
    const own = await add('johan', { paidBy: member.johan });
    expect(refusal(await approve(own, 'johan'))).toEqual([403, 'FORBIDDEN']);
    expect(refusal(await reject(own, null, 'johan'))).toEqual([403, 'FORBIDDEN']);
    expect((await rowOf(own.id))?.status).toBe('waiting');
    const events = await t.stored('access_denied');
    expect(events.at(-1)?.details).toEqual({ reason: 'expense-not-theirs' });
    expect((await approve(own, 'sara')).json<Expense>().status).toBe('approved');
  });

  it('refuses an Employee every decision, even about what they entered', async () => {
    const one = await laylas();
    for (const res of [
      await approve(one, 'layla'),
      await reject(one, null, 'layla'),
      await cancel(one, 'layla'),
      await repay(one, 'layla'),
      await undo(one, 'layla'),
    ]) {
      expect(refusal(res)).toEqual([403, 'FORBIDDEN']);
    }
    expect((await rowOf(one.id))?.status).toBe('waiting');
  });

  it('decides about the version someone saw, not about one that changed since', async () => {
    const seenByJohan = await laylas();
    await save(seenByJohan, 'layla', { amount: 999_900 });
    expect(refusal(await approve(seenByJohan))).toEqual([409, 'CHANGED_MEANWHILE']);
    const withOne = await seen(seenByJohan.id);
    await upload(withOne, jpegFixture);
    expect(refusal(await approve(withOne))).toEqual([409, 'CHANGED_MEANWHILE']);
    expect((await rowOf(withOne.id))?.status).toBe('waiting');
    expect((await approve(await seen(withOne.id))).statusCode).toBe(200);
  });

  it('lets one of two approvers decide at the same moment', async () => {
    const one = await laylas();
    const answers = await Promise.all([approve(one, 'johan'), reject(one, null, 'astrid')]);
    expect(answers.map((res) => res.statusCode).sort()).toEqual([200, 409]);
    const events = [
      ...(await t.stored('expense_approved')),
      ...(await t.stored('expense_rejected')),
    ];
    expect(events.filter((event) => event.details?.expenseId === one.id)).toHaveLength(1);
  });

  it('sends a rejected one again once it’s changed, without the note', async () => {
    const one = await laylas();
    const rejected = (await reject(one, 'Kvittot går inte att läsa')).json<Expense>();
    expect(rejected).toMatchObject({ status: 'rejected', reason: 'Kvittot går inte att läsa' });
    expect((await rowOf(one.id))?.keepUntil).toBe('2027-12-26');
    const mine = await seen(one.id, 'layla');
    expect(mine.actions).toEqual(['change', 'delete', 'addReceipt']);
    const again = (await save(mine, 'layla', { amount: 99_000 })).json<Expense>();
    expect(again).toMatchObject({ status: 'waiting', reason: null, decided: null, amount: 99_000 });
    expect((await rowOf(one.id))?.keepUntil).toBeNull();
  });

  it('leaves changing and deleting to whoever entered it', async () => {
    const one = await laylas();
    expect(refusal(await save(one, 'astrid'))).toEqual([403, 'FORBIDDEN']);
    expect(refusal(await remove(one, 'astrid'))).toEqual([403, 'FORBIDDEN']);
    expect((await remove(one, 'layla')).statusCode).toBe(204);
    expect((await get(one.id)).statusCode).toBe(404);
  });

  it('cancels with a reason, and starts the corrected one with the same receipt', async () => {
    const one = await laylas();
    const photo = await upload(one, jpegWith(exifWithGps));
    const approved = (await approve(photo.json<Expense>())).json<Expense>();
    expect((await cancel(approved, 'johan', ' ')).statusCode).toBe(422);
    const off = (await cancel(approved)).json<Expense>();
    expect(off).toMatchObject({
      status: 'cancelled',
      reason: 'Fel belopp',
      decided: { person: { name: 'Johan Ek' } },
      cancelled: { person: { name: 'Johan Ek' }, at: '2026-12-26T10:00:00.000Z' },
      actions: ['copy'],
    });
    expect((await rowOf(one.id))?.keepUntil).toBe('2034-12-31');

    const copy = await laylas({ amount: 120_000, receiptFrom: one.id });
    expect(copy).toMatchObject({
      status: 'waiting',
      receipt: { type: 'jpeg', added: { person: { name: 'Layla Haddad' } } },
    });
    // A file of its own, which opens only as this expense's.
    const [first, second] = [await rowOf(one.id), await rowOf(copy.id)];
    expect(second?.receiptSha256).toBe(first?.receiptSha256);
    expect(second?.receiptFile).not.toBe(first?.receiptFile);
    expect((await receipt(copy.id)).rawPayload.equals(jpegFixture)).toBe(true);
    expect(files()).toHaveLength(2);
  });

  it('copies no receipt that isn’t a cancelled one’s, or that they can’t open', async () => {
    const waiting = await laylas();
    await upload(waiting, jpegFixture);
    const refused = [422, { 'body.receiptFrom': 'not-found' }];
    const from = async (id: string, who: Who) =>
      refusedField(await post(screws({ receiptFrom: id }), who));
    expect(await from(waiting.id, 'layla')).toEqual(refused);
    expect(await from(randomUUID(), 'layla')).toEqual(refused);
    await cancel((await approve(await seen(waiting.id))).json<Expense>());
    expect(await from(waiting.id, 'elin')).toEqual(refused);
    // Refused for something else, it leaves no file behind.
    const body = screws({ receiptFrom: waiting.id, paidBy: member.elin });
    expect((await post(body, 'layla')).statusCode).toBe(422);
    expect(files()).toHaveLength(1);
  });

  it('says each decision in the security log, by the expense’s ID alone', async () => {
    const one = await laylas();
    const approved = (await approve(one)).json<Expense>();
    const paid = (await repay(approved)).json<Expense>();
    const unpaid = (await undo(paid)).json<Expense>();
    await cancel(unpaid);
    const other = await laylas();
    await reject(other, 'Hemligt skäl');
    /** What the log says about an expense, and who did it. */
    const said = async (name: string, id: string) =>
      (await t.stored(name))
        .filter((event) => event.details?.expenseId === id)
        .map(({ details, userId }) => ({ details, userId }));
    const byJohan = (expenseId: string) => [{ details: { expenseId }, userId: people.johan.id }];
    for (const name of [
      'expense_approved',
      'expense_repaid',
      'expense_repayment_undone',
      'expense_cancelled',
    ]) {
      expect(await said(name, one.id), name).toEqual(byJohan(one.id));
    }
    expect(await said('expense_rejected', other.id)).toEqual(byJohan(other.id));
  });
});

describe('paying people back (§5)', () => {
  it('takes a day from the expense to today, and can be undone', async () => {
    const approved = (await approve(await laylas())).json<Expense>();
    const wrong = [422, { 'body.repaidOn': 'range' }];
    expect(refusedField(await repay(approved, 'johan', '2026-12-21'))).toEqual(wrong);
    expect(refusedField(await repay(approved, 'johan', '2026-12-27'))).toEqual(wrong);
    const paid = (await repay(approved, 'johan', '2026-12-26')).json<Expense>();
    expect(paid).toMatchObject({
      repaidOn: '2026-12-26',
      repaidBy: { name: 'Johan Ek' },
      actions: ['cancel', 'undoRepayment', 'addReceipt'],
    });
    expect(refusal(await repay(paid))).toEqual([409, 'EXPENSE_LOCKED']);
    const back = (await undo(paid)).json<Expense>();
    expect(back).toMatchObject({ repaidOn: null, repaidBy: null, status: 'approved' });
  });

  it('is never a Manager’s own, and only for what a person paid', async () => {
    const own = await add('johan', { paidBy: member.johan });
    const approved = (await approve(own, 'sara')).json<Expense>();
    expect(refusal(await repay(approved, 'johan'))).toEqual([403, 'FORBIDDEN']);
    expect((await rowOf(own.id))?.repaidOn).toBeNull();
    const paid = (await repay(approved, 'sara')).json<Expense>();
    expect(refusal(await undo(paid, 'johan'))).toEqual([403, 'FORBIDDEN']);
    expect(refusal(await repay(await add('johan')))).toEqual([409, 'EXPENSE_LOCKED']);
    // An Owner has nobody above them.
    const owners = await add('astrid', { paidBy: member.astrid });
    expect((await repay(owners, 'astrid')).statusCode).toBe(200);
  });

  it('keeps the day when it’s cancelled afterwards', async () => {
    const approved = (await approve(await laylas())).json<Expense>();
    const paid = (await repay(approved)).json<Expense>();
    expect((await cancel(paid)).json<Expense>()).toMatchObject({
      status: 'cancelled',
      repaidOn: '2026-12-23',
    });
  });
});

describe('the receipt (§7, INP-5)', () => {
  it('stores a photo without its metadata, encrypted, under a name of ours', async () => {
    const one = await laylas();
    const res = await upload(one, jpegWith(exifWithGps));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<Expense>()).toMatchObject({
      receipt: {
        type: 'jpeg',
        bytes: jpegFixture.length,
        added: { person: { name: 'Layla Haddad' }, at: '2026-12-26T10:00:00.000Z' },
      },
      actions: ['change', 'delete', 'replaceReceipt'],
    });
    const [file] = files();
    expect(file).toMatch(/^[0-9a-f-]{36}\.enc$/);
    const stored = readFileSync(pathOf(file ?? ''));
    expect(stored.includes(jpegFixture.subarray(0, 16))).toBe(false);
    expect(stored.toString('latin1')).not.toContain('JFIF');

    const shown = await receipt(one.id);
    expect(shown.rawPayload.equals(jpegFixture)).toBe(true);
    expect(shown.rawPayload.toString('latin1')).not.toContain(gpsMarker);
    expect(shown.headers).toMatchObject({
      'content-type': 'image/jpeg',
      'content-disposition': 'inline; filename="receipt-2026-12-22.jpg"',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
    });
  });

  it('keeps a PDF byte for byte, and only ever offers it as a download', async () => {
    const one = await laylas();
    const pdf = makePdf({ text: 'Bygghuset', ending: '\r\n' });
    // Whatever it says it is, it's served as what it is.
    expect((await upload(one, pdf, 'layla', 'image/jpeg')).statusCode).toBe(200);
    const shown = await receipt(one.id);
    expect(shown.rawPayload.equals(pdf)).toBe(true);
    expect(shown.headers).toMatchObject({
      'content-type': 'application/pdf',
      'content-disposition': 'attachment; filename="receipt-2026-12-22.pdf"',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
    });
    expect(readFileSync(pathOf(files()[0] ?? '')).includes(Buffer.from('%PDF'))).toBe(false);
  });

  it.each([
    ['an .exe', Buffer.from('MZ\x90\0\x03\0\0\0'), 'type'],
    ['an SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'), 'type'],
    ['an HTML page', Buffer.from('<!doctype html><script>alert(1)</script>'), 'type'],
    ['a PNG the browser didn’t turn into a JPEG', makePng(), 'type'],
    ['a false PDF', Buffer.from('%PDF-1.7\n<script>alert(1)</script>'), 'structure'],
    ['a PDF with a script after its end', makePdf({ ending: '<script>x</script>' }), 'structure'],
    [
      'a photo with a script after its end',
      Buffer.concat([jpegFixture, Buffer.from('<?php system($_GET[1]); ?>')]),
      'structure',
    ],
    ['a photo cut short', jpegFixture.subarray(0, 600), 'structure'],
    ['a small photo that says it’s 30,000 pixels wide', jpegSized(30_000, 30_000), 'dimensions'],
  ])('refuses %s, and logs only which check it failed', async (_, body, problem) => {
    const one = await laylas();
    const events = await t.storedDuring('receipt_rejected', async () => {
      for (const type of ['image/jpeg', 'application/pdf']) {
        expect(refusedField(await upload(one, body, 'layla', type))).toEqual([
          422,
          { body: problem },
        ]);
      }
    });
    expect(events.map((event) => event.details)).toEqual([
      { reason: problem },
      { reason: problem },
    ]);
    expect(files()).toEqual([]);
    expect((await seen(one.id)).receipt).toBeNull();
  });

  it('refuses 6 MB before reading it, and any other type of body', async () => {
    const one = await laylas();
    const big = Buffer.alloc(6 * 1024 * 1024);
    const events = await t.storedDuring('receipt_rejected', async () => {
      expect(refusal(await upload(one, big))).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    });
    expect(events.map((event) => event.details)).toEqual([{ reason: 'size' }]);
    for (const type of ['image/png', 'image/svg+xml', 'text/html', 'application/octet-stream']) {
      expect((await upload(one, jpegFixture, 'layla', type)).statusCode, type).toBe(415);
    }
    expect(files()).toEqual([]);
  });

  it('takes exactly 5 MB', async () => {
    const one = await laylas();
    const empty = makePdf({ text: '' }).length;
    const pdf = makePdf({ text: 'x'.repeat(maxReceiptBytes - empty) });
    // The table's offsets have as many digits either way, but the last one doesn't.
    const fits = makePdf({ text: 'x'.repeat(2 * maxReceiptBytes - empty - pdf.length) });
    expect(fits).toHaveLength(maxReceiptBytes);
    expect((await upload(one, fits, 'layla', 'application/pdf')).statusCode).toBe(200);
  });

  it('is replaced or removed while the expense waits, with no file left behind', async () => {
    const one = await laylas();
    const first = (await upload(one, jpegFixture)).json<Expense>();
    const [before] = files();
    const second = (await upload(first, makePdf())).json<Expense>();
    expect(second.receipt?.type).toBe('pdf');
    expect(files()).toHaveLength(1);
    expect(files()[0]).not.toBe(before);
    // From an older version, it changes nothing.
    expect(refusal(await upload(first, jpegFixture))).toEqual([409, 'CHANGED_MEANWHILE']);
    expect(files()).toHaveLength(1);
    const path = `/${one.id}/receipt?updatedAt=${second.updatedAt}`;
    const without = (await ask('DELETE', path, 'layla')).json<Expense>();
    expect(without.receipt).toBeNull();
    expect(files()).toEqual([]);
    expect((await receipt(one.id)).statusCode).toBe(404);
  });

  it('is swapped on a rejected one before it’s sent again, by whoever entered it only', async () => {
    const withPhoto = (await upload(await laylas(), jpegFixture)).json<Expense>();
    const rejected = (await reject(withPhoto, 'Not readable')).json<Expense>();
    expect(refusal(await upload(rejected, makePdf(), 'johan'))).toEqual([403, 'FORBIDDEN']);
    const corrected = (await upload(rejected, makePdf(), 'layla')).json<Expense>();
    expect(corrected).toMatchObject({ status: 'rejected', receipt: { type: 'pdf' } });
    expect(files()).toHaveLength(1);
    const again = (await save(corrected, 'layla', {})).json<Expense>();
    expect(again).toMatchObject({ status: 'waiting', receipt: { type: 'pdf' } });
  });

  it('can be added to an approved one that has none, once, and says when and by whom', async () => {
    const approved = (await approve(await laylas())).json<Expense>();
    await clockTo(now + hour);
    const added = await upload(approved, jpegFixture, 'sara');
    expect(added.json<Expense>()).toMatchObject({
      status: 'approved',
      decided: { at: '2026-12-26T10:00:00.000Z' },
      receipt: { added: { person: { name: 'Sara Holm' }, at: '2026-12-26T11:00:00.000Z' } },
    });
    const again = added.json<Expense>();
    expect(refusal(await upload(again, makePdf(), 'layla'))).toEqual([409, 'EXPENSE_LOCKED']);
    expect(refusal(await upload(again, makePdf(), 'sara'))).toEqual([403, 'FORBIDDEN']);
    expect(files()).toHaveLength(1);
  });

  it('goes with an expense that’s deleted', async () => {
    const one = (await upload(await laylas(), jpegFixture)).json<Expense>();
    expect((await remove(one)).statusCode).toBe(204);
    expect(files()).toEqual([]);
  });

  it('refuses a file that was changed, swapped or lost, and logs it', async () => {
    const [one, two] = [await laylas(), await laylas()];
    await upload(one, jpegFixture);
    await upload(two, makePdf());
    const [a, b] = [await rowOf(one.id), await rowOf(two.id)];
    const [first, second] = [pathOf(a?.receiptFile ?? ''), pathOf(b?.receiptFile ?? '')];
    const original = readFileSync(first);
    const changed = Buffer.from(original);
    changed[60] = (changed[60] ?? 0) ^ 1;
    const damaged = [500, 'RECEIPT_DAMAGED'];
    for (const bytes of [changed, readFileSync(second), Buffer.alloc(0)]) {
      writeFileSync(first, bytes);
      const events = await t.storedDuring('document_file_refused', async () => {
        expect(refusal(await receipt(one.id))).toEqual(damaged);
      });
      expect(events.map((event) => event.details)).toEqual([{ expenseId: one.id }]);
    }
    await rm(first);
    expect(refusal(await receipt(one.id))).toEqual(damaged);
    writeFileSync(first, original);
    expect((await receipt(one.id)).statusCode).toBe(200);
  });

  it('is 20 an hour for each person, refused ones too', async () => {
    const one = await laylas();
    for (let i = 0; i < receiptUploads.max; i += 1) {
      expect((await upload(one, Buffer.from('nothing'))).statusCode).toBe(422);
    }
    const over = await upload(one, jpegFixture);
    expect(refusal(over)).toEqual([429, 'RATE_LIMITED']);
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    const events = await t.stored('rate_limit_exceeded');
    expect(events.at(-1)?.details).toEqual({ limit: 'receipts' });
    expect(files()).toEqual([]);
    const elins = await add('elin');
    expect((await upload(elins, jpegFixture, 'elin')).statusCode).toBe(200);
  });

  it('stops at 2 GB for the company', async () => {
    const [full, next] = [await laylas(), await laylas()];
    const room = jpegFixture.length;
    const fill = (receiptBytes: number) =>
      t.db
        .update(expenses)
        .set({ receiptBytes, receiptType: 'pdf', receiptFile: `${randomUUID()}.enc` })
        .where(eq(expenses.id, full.id));
    // The column holds one file's size. Two rows make up the whole here.
    const half = maxCompanyReceiptBytes / 2;
    const other = await laylas();
    await t.db.update(expenses).set({ receiptBytes: half }).where(eq(expenses.id, other.id));
    await fill(half - room + 1);
    expect(refusal(await upload(next, jpegFixture))).toEqual([409, 'RECEIPTS_FULL']);
    expect(files()).toEqual([]);
    await fill(half - room);
    expect((await upload(next, jpegFixture)).statusCode).toBe(200);
  });
});

describe('the list (§9)', () => {
  beforeEach(async () => {
    await laylas({ supplier: 'Bygghuset i Lund', amount: 125_000, spentOn: '2026-12-22' });
    const lunch = await laylas({
      supplier: 'Kafé Måsen',
      amount: 34_900,
      vatRate: 'reduced',
      spentOn: '2026-11-30',
      description: 'Lunch med 100% nöjd kund',
    });
    await approve(lunch);
    await add('johan', { supplier: 'Circle K', amount: 60_000, paidBy: member.elin });
    const wrong = await add('astrid', { supplier: 'Pappershörnan', amount: 5_000 });
    await cancel(wrong);
    await reject(await add('elin', { supplier: 'Blommor & Bin', amount: 40_000 }), null);
  });

  it('shows Owners and Managers everything, newest first, with its number and sum', async () => {
    const page = await search('johan');
    expect(page).toMatchObject({ total: 5, sum: 264_900, page: 1, person: null });
    expect(suppliers(page).at(-1)).toBe('Kafé Måsen');
    expect(page.items.find(({ supplier }) => supplier === 'Circle K')).toMatchObject({
      amount: 60_000,
      status: 'approved',
      paidBy: { payer: 'person', person: { id: member.elin, name: 'Elin Sandberg' } },
      enteredBy: { id: member.johan, name: 'Johan Ek' },
      repaidOn: null,
      hasReceipt: false,
    });
  });

  it('shows an Employee what they entered or paid, and sums only that', async () => {
    expect(await search('layla')).toMatchObject({ total: 2, sum: 159_900 });
    const elins = await search('elin');
    expect(suppliers(elins).sort()).toEqual(['Blommor & Bin', 'Circle K']);
    expect(elins.sum).toBe(100_000);
    // Asking for a colleague's gives what both of them have to do with.
    expect(await search('elin', { person: member.layla })).toMatchObject({ total: 0, sum: 0 });
  });

  it('narrows by status, by what’s to pay back, by month and by person', async () => {
    const found = async (filters: Partial<ExpenseSearch>) =>
      suppliers(await search('astrid', filters)).sort();
    expect(await found({ status: 'waiting' })).toEqual(['Bygghuset i Lund']);
    expect(await found({ status: 'rejected' })).toEqual(['Blommor & Bin']);
    expect(await found({ status: 'cancelled' })).toEqual(['Pappershörnan']);
    expect(await found({ status: 'to-pay-back' })).toEqual(['Circle K', 'Kafé Måsen']);
    expect(await found({ month: '2026-11' })).toEqual(['Kafé Måsen']);
    expect(await found({ month: '2026-02' })).toEqual([]);
    // What Johan entered counts as his, but it's Elin who gets the money.
    expect(await found({ person: member.johan })).toEqual(['Circle K']);
    expect(await found({ person: member.johan, status: 'to-pay-back' })).toEqual([]);
    expect(await search('astrid', { person: member.elin, status: 'to-pay-back' })).toMatchObject({
      total: 1,
      sum: 60_000,
      person: { id: member.elin, name: 'Elin Sandberg' },
    });
    expect(await search('astrid', { person: randomUUID() })).toMatchObject({ total: 0, items: [] });
  });

  it('leaves out what was paid back from what’s to pay back', async () => {
    const [lunch] = (await search('astrid', { search: 'masen' })).items;
    await repay(await seen(lunch?.id ?? ''));
    expect(suppliers(await search('astrid', { status: 'to-pay-back' }))).toEqual(['Circle K']);
  });

  it('finds the supplier or what it was for, without capitals, accents or LIKE’s signs', async () => {
    const found = async (text: string) => suppliers(await search('astrid', { search: text }));
    expect(await found('KAFE')).toEqual(['Kafé Måsen']);
    expect(await found('nöjd')).toEqual(['Kafé Måsen']);
    expect(await found('100%')).toEqual(['Kafé Måsen']);
    expect(await found('1%0')).toEqual([]);
    expect(await found('"; drop table expenses; --')).toEqual([]);
  });

  it('gives 50 a page, none of them twice', async () => {
    const [one] = await t.db.select().from(expenses).limit(1);
    if (one === undefined) throw new Error('no expense');
    const status = { ...one, status: 'waiting' as const, supplier: 'Många' };
    await t.db
      .insert(expenses)
      .values(Array.from({ length: 60 }, () => ({ ...status, id: randomUUID() })));
    const pages = await Promise.all(
      [1, 2, 3].map((page) => search('astrid', { search: 'Många', page })),
    );
    expect(pages.map(({ items }) => items.length)).toEqual([50, 10, 0]);
    expect(new Set(pages.flatMap(({ items }) => items.map(({ id }) => id))).size).toBe(60);
    expect(pages.map(({ total }) => total)).toEqual([60, 60, 60]);
  });
});

describe('who hears what (§10)', () => {
  const bell = async (who: Who) =>
    (
      await t.request('GET', `${api}/notifications`, { cookies: [session[who]] })
    ).json<NotificationPage>().items;
  const lines = async (who: Who) =>
    (await bell(who)).map(({ type, count, actor, subject }) => [
      type,
      count,
      actor?.name,
      subject === 'gone' ? 'gone' : subject.path,
    ]);

  it('tells everyone who can approve it, in one line for each sender', async () => {
    for (let i = 0; i < 5; i += 1) await laylas();
    await add('elin');
    const waiting = (who: Who) => `/expenses?status=waiting&person=${member[who]}`;
    for (const who of ['astrid', 'olof', 'johan', 'sara'] as const) {
      expect((await lines(who)).sort(), who).toEqual([
        ['expense.sent', 1, 'Elin Sandberg', waiting('elin')],
        ['expense.sent', 5, 'Layla Haddad', waiting('layla')],
      ]);
    }
    expect(await lines('layla')).toEqual([]);
  });

  it('leaves out a Manager who sent their own, and what needed nobody’s approval', async () => {
    await add('johan', { paidBy: member.johan });
    await add('johan');
    expect(await lines('johan')).toEqual([]);
    expect(await lines('sara')).toHaveLength(1);
    expect((await lines('astrid'))[0]?.[1]).toBe(1);
  });

  it('tells whoever entered it that it was rejected, and the approvers when it’s sent again', async () => {
    const one = await laylas({ supplier: 'Kafé Måsen' });
    await reject(one, null, 'astrid');
    const [line] = await bell('layla');
    expect(line).toMatchObject({
      type: 'expense.rejected',
      actor: { name: 'Astrid Lindqvist' },
      subject: { label: 'Kafé Måsen', path: `/expenses/${one.id}` },
      params: {},
    });
    // Saving one that still waits tells nobody a second time.
    const again = (await save(await seen(one.id, 'layla'))).json<Expense>();
    await save(again);
    expect((await lines('johan'))[0]?.[1]).toBe(2);
    expect(await bell('elin')).toEqual([]);
  });

  it('keeps no amount or supplier in what’s stored, and shows nothing out of reach', async () => {
    const one = await laylas();
    await reject(one, 'Hemligt skäl');
    const stored = JSON.stringify(await t.db.select().from(notifications));
    for (const secret of ['Bygghuset', '125000', 'Hemligt']) expect(stored).not.toContain(secret);
    await setMember('johan', { role: 'employee' });
    expect((await lines('johan')).map((line) => line[3])).toEqual(['gone']);
    await remove(await seen(one.id, 'layla'));
    expect((await lines('layla')).map((line) => line[3])).toEqual(['gone']);
  });
});

describe('the rest of the company (§10)', () => {
  it('locks the country while there’s an expense', async () => {
    const locked = async () =>
      (await t.request('GET', `${api}/company`, { cookies: [session.astrid] })).json<{
        countryLocked: boolean;
      }>().countryLocked;
    expect(await locked()).toBe(false);
    const one = await laylas();
    expect(await locked()).toBe(true);
    await remove(one);
    expect(await locked()).toBe(false);
  });

  it('deletes each after its last day, with its receipt, and leaves the ones that wait', async () => {
    const [waiting, approved, rejected] = [await laylas(), await laylas(), await laylas()];
    for (const one of [waiting, approved, rejected]) await upload(one, jpegFixture);
    await approve(await seen(approved.id));
    await reject(await seen(rejected.id), null);
    const left = async () =>
      (await t.db.select({ id: expenses.id }).from(expenses)).map(({ id }) => id).sort();
    const night = (day: string) => new Date(`${day}T02:00:00.000Z`);
    expect(await deleteExpiredExpenses(t.db, night('2027-12-26'))).toBe(0);
    expect(await deleteExpiredExpenses(t.db, night('2027-12-27'))).toBe(1);
    expect(await left()).toEqual([waiting.id, approved.id].sort());
    expect(await deleteOrphanUploads(t.db, storageDir, night('2027-12-27'))).toBe(1);
    expect(await deleteExpiredExpenses(t.db, night('2034-12-31'))).toBe(0);
    expect(await deleteExpiredExpenses(t.db, night('2035-01-01'))).toBe(1);
    expect(await left()).toEqual([waiting.id]);
    expect(await deleteOrphanUploads(t.db, storageDir, night('2035-01-01'))).toBe(1);
    expect(files()).toEqual([(await rowOf(waiting.id))?.receiptFile]);
  });

  it('keeps suppliers, descriptions, amounts and reasons out of the logs', async () => {
    const one = await laylas({ supplier: 'Hemliga Butiken', description: 'Hemligt ändamål' });
    await upload(one, jpegFixture);
    await reject(await seen(one.id), 'Hemligt skäl');
    await search('astrid', { search: 'Hemliga Butiken' });
    await post({ ...screws({ supplier: 'Hemliga Butiken' }), amount: -7_654_321 }, 'layla');
    const log = t.logText();
    for (const secret of ['Hemlig', 'hemlig', '125000', '7654321', 'layla@']) {
      expect(log, secret).not.toContain(secret);
    }
  });

  it('refuses a change without the CSRF token', async () => {
    const one = await laylas();
    const res = await t.app.inject({
      method: 'POST',
      url: `${api}/expenses/${one.id}/approve`,
      headers: { cookie: session.johan, origin: 'https://erp.example.com' },
      payload: { updatedAt: one.updatedAt },
    });
    expect(res.statusCode).toBe(403);
    expect(
      await t.db.$count(expenses, and(eq(expenses.id, one.id), eq(expenses.status, 'waiting'))),
    ).toBe(1);
  });
});
