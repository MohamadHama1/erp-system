// Expenses in exports and deletions, against the test database (SPEC-finance §10, SPEC-privacy §5 to
// §7, T50): what a person's and the company's file hold, receipts included; what deleting someone
// takes with it, and what the law keeps. Everyone here is made up.
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { jpegFixture } from '../../../../tests/fixtures/images.ts';
import { makePdf } from '../../../../tests/fixtures/pdfs.ts';
import { unzip } from '../../../../tests/fixtures/unzip.ts';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import type { Expense } from '../../../shared/finance/expense.ts';
import type { ErasurePreview } from '../../../shared/privacy/api.ts';
import { expenses } from '../../db/schema/index.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;

type Who = 'astrid' | 'johan' | 'layla';
let t: IdentityApp;
let storageDir: string;
let companyId: string;
const people = {} as Record<Who, Person>;
const memberId = {} as Record<Who, string>;
const session = {} as Record<Who, string>;

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), 'erp-receipts-data-'));
  t = await createIdentityApp({ storageDir });
});
afterAll(async () => {
  await t.close();
  await rm(storageDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await rm(join(storageDir, 'uploads'), { recursive: true, force: true });
  await t.reset();
  companyId = await t.addCompany(workspace, 'Nordvik & Lund AB');
  for (const [key, name, role] of [
    ['astrid', 'Astrid Lindqvist', 'owner'],
    ['johan', 'Johan Ek', 'manager'],
    ['layla', 'Layla Haddad', 'employee'],
  ] as const) {
    people[key] = await t.addPerson(name, `${key}@nordvik-lund.example`);
    memberId[key] = await t.addMember(companyId, people[key].id, role);
    session[key] = await t.signIn(workspace, people[key]);
  }
  await t.clockTo(Date.parse('2026-12-26T10:00:00.000Z'));
  await t.reauthenticate(workspace, session.astrid, people.astrid);
});

const folder = () => join(storageDir, 'uploads', 'finance', companyId);
const files = () => (existsSync(folder()) ? readdirSync(folder()) : []);

const post = (path: string, payload: object, who: Who = 'astrid') =>
  t.request('POST', `${api}${path}`, { cookies: [session[who]], payload });
const get = (path: string) => t.request('GET', `${api}${path}`, { cookies: [session.astrid] });

async function add(
  supplier: string,
  { by, paidBy = null, receipt }: { by: Who; paidBy?: Who | null; receipt?: Buffer },
): Promise<Expense> {
  const made = await post(
    '/expenses',
    {
      spentOn: '2026-12-22',
      supplier,
      amount: 125_000,
      vatRate: 'standard',
      description: 'Till hyllorna',
      paidBy: paidBy === null ? null : memberId[paidBy],
      receiptFrom: null,
    },
    by,
  );
  expect(made.statusCode, made.body).toBe(201);
  const one = made.json<Expense>();
  if (receipt === undefined) return one;
  const added = await t.request(
    'PUT',
    `${api}/expenses/${one.id}/receipt?updatedAt=${one.updatedAt}`,
    { cookies: [session[by]], body: receipt, contentType: 'image/jpeg' },
  );
  expect(added.statusCode, added.body).toBe(200);
  return added.json<Expense>();
}
async function decide(
  { id, updatedAt }: Expense,
  how: 'approve' | 'reject' | 'cancel',
  who: Who = 'johan',
): Promise<Expense> {
  const reason = { approve: {}, reject: { reason: 'Oläsligt' }, cancel: { reason: 'Fel dag' } };
  const res = await post(`/expenses/${id}/${how}`, { updatedAt, ...reason[how] }, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Expense>();
}

async function exportOf(payload: object): Promise<LightMyRequestResponse> {
  const res = await post('/privacy/export', { language: 'sv', ...payload });
  expect(res.statusCode).toBe(200);
  return res;
}
interface Exported {
  expenses: Record<string, unknown>[];
}
const expensesIn = (res: LightMyRequestResponse) =>
  JSON.parse(
    unzip(res.rawPayload).get('finance/expenses.json')?.data.toString('utf8') ?? '{}',
  ) as Exported;
/** Sorted here: the database's own order puts Å with A. */
const left = async () =>
  (await t.db.select().from(expenses)).map(({ supplier, status }) => [supplier, status]).sort();

describe('exports', () => {
  it('give the company everything, with the receipts as they came in', async () => {
    const pdf = makePdf({ text: 'Tåg' });
    const photo = await add('=Bygghuset', { by: 'layla', paidBy: 'layla', receipt: jpegFixture });
    await decide(photo, 'approve');
    await add('SJ', { by: 'johan', receipt: pdf });
    await add('Utan kvitto', { by: 'johan' });
    const res = await exportOf({ scope: 'company' });
    const { expenses: all } = expensesIn(res);
    const at = '2026-12-26T10:00:00.000Z';
    const bygghuset = all.find(({ id }) => id === photo.id);
    expect(bygghuset).toMatchObject({
      supplier: '=Bygghuset',
      amount: 125_000,
      vatRate: 2500,
      vatAmount: 25_000,
      paidBy: 'person',
      paidByMemberId: people.layla.id,
      status: 'approved',
      createdByMemberId: people.layla.id,
      decidedByMemberId: people.johan.id,
      decidedAt: at,
      keepUntil: '2034-12-31',
      receipt: expect.stringMatching(/^files\/finance\/receipts\/2026-12-22-[12]\.jpg$/) as unknown,
    });
    const found = unzip(res.rawPayload);
    expect(found.get(String(bygghuset?.receipt))?.data.equals(jpegFixture)).toBe(true);
    const train = all.find(({ supplier }) => supplier === 'SJ');
    expect(found.get(String(train?.receipt))?.data.equals(pdf)).toBe(true);
    expect(train?.receipt).toMatch(/\.pdf$/);
    expect(all.find(({ supplier }) => supplier === 'Utan kvitto')?.receipt).toBeNull();
    const csv = found.get('finance/expenses.csv')?.data.toString('utf8') ?? '';
    expect(csv.trimEnd().split('\r\n')).toHaveLength(4);
    expect(csv).toContain(`${photo.id},2026-12-22,'=Bygghuset,Till hyllorna,125000,2500,25000,`);
  });

  it('leave out a receipt whose file was changed, and say so in the data', async () => {
    await add('Bygghuset', { by: 'layla', receipt: jpegFixture });
    writeFileSync(join(folder(), files()[0] ?? ''), 'something else');
    const res = await exportOf({ scope: 'company' });
    expect(expensesIn(res).expenses).toMatchObject([{ supplier: 'Bygghuset', receipt: null }]);
    expect([...unzip(res.rawPayload).keys()].join()).not.toContain('receipts/');
  });

  it('give a person what they entered or paid, with receipts, and nobody’s name', async () => {
    const own = await add('Hennes', { by: 'layla', paidBy: 'layla', receipt: jpegFixture });
    await decide(own, 'reject');
    await add('Åt henne', { by: 'johan', paidBy: 'layla' });
    await add('Företagets', { by: 'layla' });
    await add('Johans', { by: 'johan', receipt: makePdf() });
    const res = await exportOf({ scope: 'member', memberId: memberId.layla });
    const { expenses: theirs } = expensesIn(res);
    const flags = theirs.map(({ supplier, entered, paid }) => [supplier, entered, paid]);
    expect(flags.sort()).toEqual([
      ['Företagets', true, false],
      ['Hennes', true, true],
      ['Åt henne', false, true],
    ]);
    expect(theirs.find(({ supplier }) => supplier === 'Hennes')).toMatchObject({
      reason: 'Oläsligt',
      receipt: 'files/finance/receipts/2026-12-22-1.jpg',
    });
    const names = [...unzip(res.rawPayload).keys()].filter((name) => name.includes('receipts/'));
    expect(names).toEqual(['files/finance/receipts/2026-12-22-1.jpg']);
    for (const secret of [people.johan.id, 'Johan', memberId.johan]) {
      expect(JSON.stringify(theirs)).not.toContain(secret);
    }
  });
});

describe('deletions', () => {
  it('of a person take what waits and was rejected, and keep the rest without the name', async () => {
    const approved = await decide(
      await add('Godkänt', { by: 'layla', paidBy: 'layla', receipt: jpegFixture }),
      'approve',
    );
    const second = await add('Makulerat', { by: 'layla', paidBy: 'layla' });
    await decide(await decide(second, 'approve'), 'cancel');
    await add('Väntar', { by: 'layla', paidBy: 'layla', receipt: makePdf() });
    await decide(await add('Avslaget', { by: 'layla', receipt: jpegFixture }), 'reject');
    await add('Åt henne', { by: 'johan', paidBy: 'layla' });
    await add('Johans', { by: 'johan' });
    expect(files()).toHaveLength(3);

    const erasure = `/privacy/members/${memberId.layla}`;
    const preview = (await get(`${erasure}/erasure`)).json<ErasurePreview>();
    // One of hers waits. Two approved ones aren't paid back: her own, and the one Johan entered.
    expect(preview.expenses).toEqual({ waiting: 1, toPayBack: 2 });
    const planned = preview.outcomes.filter(({ table }) => table === 'expenses');
    expect(planned).toEqual([
      { table: 'expenses', action: 'deleted', rows: 2 },
      {
        table: 'expenses',
        action: 'kept',
        rows: 3,
        until: '2034-12-31',
        why: 'approved-expenses',
      },
    ]);

    const res = await post(`${erasure}/erase`, { email: people.layla.email });
    expect(res.statusCode, res.body).toBe(200);
    expect(await left()).toEqual([
      ['Godkänt', 'approved'],
      ['Johans', 'approved'],
      ['Makulerat', 'cancelled'],
      ['Åt henne', 'approved'],
    ]);
    // The approved one keeps its receipt and says it was a person's, without saying whose.
    expect(files()).toHaveLength(1);
    const kept = (await get(`/expenses/${approved.id}`)).json<Expense>();
    expect(kept).toMatchObject({
      enteredBy: null,
      paidBy: { payer: 'person', person: null },
      receipt: { added: { person: null } },
      decided: { person: { name: 'Johan Ek' } },
    });
    expect((await get(`/expenses/${approved.id}/receipt`)).rawPayload.equals(jpegFixture)).toBe(
      true,
    );
    expect(JSON.stringify(await t.db.select().from(expenses))).not.toContain(people.layla.id);
  });

  it('of whoever approved others’ take only the name off them', async () => {
    const one = await decide(await add('Laylas', { by: 'layla', paidBy: 'layla' }), 'approve');
    await decide(await add('Avslaget', { by: 'layla' }), 'reject');
    await add('Väntar', { by: 'layla' });
    const erasure = `/privacy/members/${memberId.johan}`;
    const preview = (await get(`${erasure}/erasure`)).json<ErasurePreview>();
    expect(preview.expenses).toEqual({ waiting: 0, toPayBack: 0 });
    expect(preview.outcomes.filter(({ table }) => table === 'expenses')).toEqual([
      { table: 'expenses', action: 'anonymised', rows: 2 },
    ]);
    const res = await post(`${erasure}/erase`, { email: people.johan.email });
    expect(res.statusCode, res.body).toBe(200);
    expect(await left()).toHaveLength(3);
    expect((await get(`/expenses/${one.id}`)).json<Expense>().decided).toEqual({
      person: null,
      at: '2026-12-26T10:00:00.000Z',
    });
  });

  it('of the company take them all, with the folder of receipts', async () => {
    await add('Bygghuset', { by: 'layla', receipt: jpegFixture });
    expect(files()).toHaveLength(1);
    const res = await post('/privacy/company/delete', { workspace, exported: true });
    expect(res.statusCode, res.body).toBe(204);
    expect(await left()).toEqual([]);
    expect(existsSync(folder())).toBe(false);
  });
});
