// Exporting and deleting a customer against the test database (SPEC-customers §7, SPEC-privacy §5
// and §6, T32), and what happens to the notes about them (T33): what the file holds, what goes and what stays, the typed name, the fresh code, who
// may do it, the shared hourly limit, and the company's export and deletion with customers in it.
// Another company's customer is in tests/tenancy.db.test.ts. Everyone here is made up.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { unzip } from '../../../../tests/fixtures/unzip.ts';
import type { Customer, CustomerInput } from '../../../shared/customers/customer.ts';
import { emptyCustomer } from '../../../shared/customers/customer.ts';
import type { Note } from '../../../shared/customers/note.ts';
import type { CustomerErasurePreview } from '../../../shared/privacy/api.ts';
import { companies, customerNotes, customers, customerTags } from '../../db/schema/index.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;

let t: IdentityApp;
let companyId: string;
const people = {} as Record<'astrid' | 'johan' | 'layla', Person>;

beforeAll(async () => {
  t = await createIdentityApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  companyId = await t.addCompany(workspace, 'Nordvik & Lund AB');
  for (const [key, name, role] of [
    ['astrid', 'Astrid Lindqvist', 'owner'],
    ['johan', 'Johan Ek', 'manager'],
    ['layla', 'Layla Haddad', 'employee'],
  ] as const) {
    people[key] = await t.addPerson(name, `${key}@nordvik-lund.example`);
    await t.addMember(companyId, people[key].id, role);
  }
});

async function signedIn(key: keyof typeof people, reauth = false): Promise<string> {
  const session = await t.signIn(workspace, people[key]);
  if (reauth) await t.reauthenticate(workspace, session, people[key]);
  return session;
}

const kafe: CustomerInput = {
  ...emptyCustomer('SE'),
  kind: 'company',
  name: 'Kafé Måsen',
  contactPerson: 'Åsa Öberg',
  email: 'asa@kafe-masen.example',
  vatId: 'SE850100123701',
  tags: ['Stammis', 'Kafé'],
};
const formula: CustomerInput = {
  ...emptyCustomer('SE'),
  name: '=HYPERLINK("https://elsewhere.example")',
  tags: ['Stammis'],
};

async function add(session: string, input: CustomerInput): Promise<Customer> {
  const res = await t.request('POST', `${api}/customers`, { cookies: [session], payload: input });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Customer>();
}
/** A note, a second after the last one. */
async function note(session: string, customerId: string, body: string): Promise<Note> {
  t.clock.now += 1000;
  const res = await t.request('POST', `${api}/customers/${customerId}/notes`, {
    cookies: [session],
    payload: { body },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Note>();
}
/** The ID of someone's membership, which a member's export and deletion go by. */
async function memberIdOf(owner: string, name: string): Promise<string> {
  const res = await t.request('GET', `${api}/members`, { cookies: [owner] });
  const { members } = res.json<{ members: { id: string; name: string }[] }>();
  return members.find((member) => member.name === name)?.id ?? '';
}
const exportOf = (session: string, payload: object) =>
  t.request('POST', `${api}/privacy/export`, {
    cookies: [session],
    payload: { language: 'sv', ...payload },
  });
const preview = (session: string, id: string) =>
  t.request('GET', `${api}/privacy/customers/${id}/erasure`, { cookies: [session] });
const erase = (session: string, id: string, name: string) =>
  t.request('POST', `${api}/privacy/customers/${id}/erase`, {
    cookies: [session],
    payload: { name },
  });

const codeOf = (res: LightMyRequestResponse) => res.json<{ error: { code: string } }>().error.code;
const fileOf = (res: LightMyRequestResponse, name: string) =>
  unzip(res.rawPayload).get(name)?.data.toString('utf8') ?? '';

describe('exporting a customer', () => {
  it('gives everything about them, decrypted, and nobody else, after a fresh code', async () => {
    const owner = await signedIn('astrid');
    const customer = await add(owner, kafe);
    const other = await add(owner, formula);
    const layla = await signedIn('layla');
    const first = await note(layla, customer.id, 'Ring före 9.');
    const second = await note(owner, customer.id, 'Vill ha\ntvå offerter.');
    await note(layla, other.id, 'About someone else');
    t.clock.now += 1000;
    const changed = await t.request('PUT', `${api}/customers/${customer.id}/notes/${first.id}`, {
      cookies: [layla],
      payload: { body: 'Ring före 10.' },
    });
    const refused = await exportOf(owner, { scope: 'customer', customerId: customer.id });
    expect([refused.statusCode, codeOf(refused)]).toEqual([403, 'REAUTH_REQUIRED']);

    await t.reauthenticate(workspace, owner, people.astrid);
    const res = await exportOf(owner, { scope: 'customer', customerId: customer.id });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toMatch(
      new RegExp(
        `filename="erp-system-${workspace}-customer-${customer.id.slice(0, 8)}-[\\d-]+\\.zip"`,
      ),
    );
    expect([...unzip(res.rawPayload).keys()]).toEqual([
      'customers/customer.json',
      'tasks/projects.json',
      'sales/invoices.json',
      'sales/quotes.json',
      'calendar/appointments.json',
      'README.txt',
      'manifest.json',
    ]);
    // The notes with their times, newest first, and nothing about who wrote them (§7).
    const file = fileOf(res, 'customers/customer.json');
    expect(JSON.parse(file)).toEqual({
      ...customer,
      notes: [
        { body: 'Vill ha\ntvå offerter.', createdAt: second.createdAt, editedAt: null },
        {
          body: 'Ring före 10.',
          createdAt: first.createdAt,
          editedAt: changed.json<Note>().editedAt,
        },
      ],
    });
    for (const author of [people.layla.id, people.astrid.id, 'Layla', 'Astrid']) {
      expect(file).not.toContain(author);
    }
    expect(customer.vatId).toBe('SE850100123701');
    expect(fileOf(res, 'README.txt')).toContain('Uppgifterna om Kafé Måsen');

    const [event] = await t.stored('privacy_exported');
    expect(event).toMatchObject({
      userId: people.astrid.id,
      targetUserId: null,
      details: { scope: 'customer', customerId: customer.id },
    });
    // The log has their random ID, never their name.
    expect(JSON.stringify(event)).not.toContain('Måsen');
    expect(t.logText()).not.toContain('Måsen');
    // Only a whole-company export emails the Owners.
    expect(t.mailer.sent.filter((mail) => mail.subject.includes('export'))).toEqual([]);
  });

  it('is part of the company’s export, with formulas defused in the CSV', async () => {
    const owner = await signedIn('astrid', true);
    const first = await add(owner, kafe);
    t.clock.now += 1000;
    const second = await add(owner, formula);
    await t.request('POST', `${api}/customers/${second.id}/status`, {
      cookies: [owner],
      payload: { status: 'archived' },
    });
    const layla = await signedIn('layla');
    const written = await note(layla, first.id, '=1+1, "enligt Åsa"\nRing igen.');
    const res = await exportOf(owner, { scope: 'company' });
    expect(res.statusCode).toBe(200);
    const all = JSON.parse(fileOf(res, 'customers/customers.json')) as {
      customers: (Customer & { notes: unknown[] })[];
    };
    expect(all.customers.map((each) => [each.id, each.vatId, each.archivedAt !== null])).toEqual([
      [first.id, 'SE850100123701', false],
      [second.id, null, true],
    ]);
    const rows = fileOf(res, 'customers/customers.csv').trim().split('\r\n');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toContain('SE850100123701,Kafé; Stammis,');
    expect(rows[2]).toContain(`"'=HYPERLINK(""https://elsewhere.example"")"`);
    // The whole company's data: the authors too, by the IDs members.json explains.
    const { id, body, createdAt } = written;
    expect(all.customers.map((each) => each.notes)).toEqual([
      [{ id, authorUserId: people.layla.id, body, createdAt, editedAt: null }],
      [],
    ]);
    expect(fileOf(res, 'customers/notes.csv')).toBe(
      '\uFEFFid,customer_id,author_user_id,body,created_at,edited_at\r\n' +
        `${id},${first.id},${people.layla.id},"'=1+1, ""enligt Åsa""\nRing igen.",${createdAt},\r\n`,
    );
  });

  it('isn’t in a member’s export, which has only the times of the notes they wrote', async () => {
    const owner = await signedIn('astrid', true);
    const { id } = await add(owner, kafe);
    const written = await note(await signedIn('layla'), id, 'Prata med Åsa.');
    await note(owner, id, 'Någon annans');
    const memberId = await memberIdOf(owner, 'Layla Haddad');
    const res = await exportOf(owner, { scope: 'member', memberId });
    expect(res.statusCode).toBe(200);
    const files = unzip(res.rawPayload);
    expect([...files.keys()].filter((name) => name.startsWith('customers/'))).toEqual([
      'customers/notes-written.csv',
    ]);
    expect(fileOf(res, 'customers/notes-written.csv')).toBe(
      `\uFEFFcreated_at,edited_at\r\n${written.createdAt},\r\n`,
    );
    for (const { data } of files.values()) {
      const text = data.toString('utf8');
      for (const theirs of ['Prata med', 'Någon annans', 'Måsen', id]) {
        expect(text).not.toContain(theirs);
      }
    }
  });
});

describe('deleting a member', () => {
  it('keeps their notes, without anything that leads back to them', async () => {
    const owner = await signedIn('astrid', true);
    const { id } = await add(owner, kafe);
    const layla = await signedIn('layla');
    await note(layla, id, 'Ring före 9.');
    await note(layla, id, 'Vill ha offert.');
    const own = await note(owner, id, 'Betalt.');
    const memberId = await memberIdOf(owner, 'Layla Haddad');
    const shown = await t.request('GET', `${api}/privacy/members/${memberId}/erasure`, {
      cookies: [owner],
    });
    const anonymised = { table: 'customer_notes', action: 'anonymised', rows: 2 };
    expect(shown.json<{ outcomes: unknown[] }>().outcomes).toContainEqual(anonymised);

    const res = await t.request('POST', `${api}/privacy/members/${memberId}/erase`, {
      cookies: [owner],
      payload: { email: people.layla.email },
    });
    expect(res.statusCode, res.body).toBe(200);
    const read = await t.request('GET', `${api}/customers/${id}/notes`, { cookies: [owner] });
    expect(read.json<{ notes: Note[] }>().notes.map((one) => [one.body, one.author])).toEqual([
      ['Betalt.', 'Astrid Lindqvist'],
      ['Vill ha offert.', null],
      ['Ring före 9.', null],
    ]);
    const stored = await t.db.select().from(customerNotes).orderBy(customerNotes.createdAt);
    expect(stored.map((row) => row.authorUserId)).toEqual([null, null, people.astrid.id]);
    expect(stored[2]?.id).toBe(own.id);
  });
});

describe('deleting a customer', () => {
  const rows = async () => ({
    notes: await t.db.select().from(customerNotes).orderBy(customerNotes.id),
    customers: await t.db.select().from(customers).orderBy(customers.id),
    tags: await t.db.select().from(customerTags).orderBy(customerTags.id),
  });

  it('shows what goes, then deletes them, their tags and notes, and leaves everyone else', async () => {
    const owner = await signedIn('astrid', true);
    const customer = await add(owner, kafe);
    const kept = await add(owner, formula);
    await note(await signedIn('layla'), customer.id, 'Ring före 9.');
    await note(owner, customer.id, 'Betalt.');
    const keptNote = await note(owner, kept.id, 'About someone else');

    const shown = await preview(owner, customer.id);
    expect(shown.headers['cache-control']).toBe('no-store');
    expect(shown.json<CustomerErasurePreview>()).toEqual({
      name: 'Kafé Måsen',
      outcomes: [
        { table: 'customers', action: 'deleted', rows: 1 },
        { table: 'customer_tags', action: 'deleted', rows: 2 },
        { table: 'customer_notes', action: 'deleted', rows: 2 },
      ],
      projects: { items: [], total: 0 },
    });

    const wrong = await erase(owner, customer.id, 'Kafé Masen');
    expect(wrong.statusCode).toBe(422);
    expect(wrong.json<{ error: { fields: unknown } }>().error.fields).toEqual({
      'body.name': 'mismatch',
    });
    expect((await rows()).customers).toHaveLength(2);

    // Capitals and spaces don't matter.
    const res = await erase(owner, customer.id, '  kafé   MÅSEN ');
    expect([res.statusCode, res.json()]).toEqual([200, { name: 'Kafé Måsen' }]);
    const left = await rows();
    expect(left.customers.map((row) => row.id)).toEqual([kept.id]);
    expect(left.tags.map((row) => row.customerId)).toEqual([kept.id]);
    expect(left.notes.map((row) => row.id)).toEqual([keptNote.id]);
    expect((await preview(owner, customer.id)).statusCode).toBe(404);
    expect((await erase(owner, customer.id, 'Kafé Måsen')).statusCode).toBe(404);

    const [event] = await t.stored('privacy_customer_deleted');
    expect(event).toMatchObject({
      outcome: 'succeeded',
      companyId,
      userId: people.astrid.id,
      details: { customerId: customer.id },
    });
    expect(JSON.stringify(event)).not.toContain('Måsen');
  });

  it('works for an archived customer too', async () => {
    const owner = await signedIn('astrid', true);
    const { id } = await add(owner, kafe);
    await t.request('POST', `${api}/customers/${id}/status`, {
      cookies: [owner],
      payload: { status: 'archived' },
    });
    expect((await erase(owner, id, kafe.name)).statusCode).toBe(200);
    expect(await rows()).toEqual({ customers: [], tags: [], notes: [] });
  });

  it('needs a fresh code, and an Owner', async () => {
    const owner = await signedIn('astrid');
    const { id } = await add(owner, kafe);
    const before = await rows();
    const stale = await erase(owner, id, kafe.name);
    expect([stale.statusCode, codeOf(stale)]).toEqual([403, 'REAUTH_REQUIRED']);
    for (const key of ['johan', 'layla'] as const) {
      const session = await signedIn(key, true);
      const answers = [
        await preview(session, id),
        await erase(session, id, kafe.name),
        await exportOf(session, { scope: 'customer', customerId: id }),
      ];
      expect(answers.map((res) => [res.statusCode, codeOf(res)])).toEqual(
        answers.map(() => [403, 'FORBIDDEN']),
      );
    }
    expect(await rows()).toEqual(before);
    expect(await t.stored('privacy_customer_deleted')).toEqual([]);
  });

  it('shares the 20 deletions an hour with members', async () => {
    const owner = await signedIn('astrid', true);
    const at = new Date(t.clock.now);
    const ids = Array.from({ length: 21 }, () => randomUUID());
    await t.db.insert(customers).values(
      ids.map((id) => ({
        id,
        companyId,
        kind: 'person' as const,
        name: 'Anna Berg',
        country: 'SE',
        createdAt: at,
        updatedAt: at,
      })),
    );
    const statuses: number[] = [];
    for (const id of ids) statuses.push((await erase(owner, id, 'Anna Berg')).statusCode);
    expect(statuses).toEqual([...Array.from({ length: 20 }, () => 200), 429]);
    expect(t.events('rate_limit_exceeded').join()).toContain('"limit":"privacy-deletions"');
  });
});

describe('deleting the company', () => {
  it('takes its customers, tags and notes with it', async () => {
    const owner = await signedIn('astrid', true);
    await note(owner, (await add(owner, kafe)).id, 'Betalt.');
    const otherId = await t.addCompany('bergmann-haustechnik', 'Bergmann Haustechnik GmbH', 'DE');
    const at = new Date(t.clock.now);
    const theirs = randomUUID();
    await t.db.insert(customers).values({
      id: theirs,
      companyId: otherId,
      kind: 'person',
      name: 'Renate Vogel',
      country: 'DE',
      createdAt: at,
      updatedAt: at,
    });
    const res = await t.request('POST', `${api}/privacy/company/delete`, {
      cookies: [owner],
      payload: { workspace, exported: true },
    });
    expect(res.statusCode).toBe(204);
    expect(await t.db.$count(companies, eq(companies.id, companyId))).toBe(0);
    expect(await t.db.$count(customerTags)).toBe(0);
    expect(await t.db.$count(customerNotes)).toBe(0);
    expect((await t.db.select().from(customers)).map((row) => row.id)).toEqual([theirs]);
  });
});
