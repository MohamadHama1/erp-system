// Notes on a customer against the test database (SPEC-customers §6, §9, §11, §12, T33): who may
// write, change and delete them (ADM-1), 422s for a text that isn't one and for a note that names
// its author (INP-1), 404s, archived customers, pages, former members, people acting at the same
// moment, and no note's text in the logs (LOG-2). Another company's notes are in
// tests/tenancy.db.test.ts, export and deletion in personal-data.db.test.ts. Everyone is made up.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { deleteCustomerDuring } from '../../../../tests/setup/clash.ts';
import { emptyCustomer, type Customer } from '../../../shared/customers/customer.ts';
import { maxNoteLength, type Note, type NotePage } from '../../../shared/customers/note.ts';
import { customerNotes, customers, memberships, users } from '../../db/schema/index.ts';

const workspace = 'nordvik-lund';
const base = `/api/c/${workspace}/customers`;

let t: IdentityApp;
let companyId: string;
type Who = 'astrid' | 'johan' | 'layla' | 'elin' | 'sven';
const people = {} as Record<Who, Person>;
const session = {} as Record<Who, string>;

async function join(key: Who, name: string, role: 'owner' | 'manager' | 'employee') {
  people[key] = await t.addPerson(name, `${key}@nordvik-lund.example`);
  await t.addMember(companyId, people[key].id, role);
  session[key] = await t.signIn(workspace, people[key]);
}

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  companyId = await t.addCompany(workspace, 'Nordvik & Lund AB');
  await join('astrid', 'Astrid Lindqvist', 'owner');
  await join('johan', 'Johan Ek', 'manager');
  await join('layla', 'Layla Haddad', 'employee');
  await join('elin', 'Elin Sandberg', 'employee');
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.db.delete(customers); // and their notes
  t.clock.now = Date.now();
});

const as = (who: Who) => ({ cookies: [session[who]] });
const send = (method: 'POST' | 'PUT', path: string, who: Who, payload: object) =>
  t.request(method, `${base}/${path}`, { ...as(who), payload });

async function addCustomer(name = 'Kafé Måsen'): Promise<string> {
  const payload = { ...emptyCustomer('SE'), name };
  const res = await t.request('POST', base, { ...as('johan'), payload });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Customer>().id;
}
async function setStatus(id: string, status: 'active' | 'archived') {
  expect((await send('POST', `${id}/status`, 'johan', { status })).statusCode).toBe(200);
}
/** A note, a minute after the last one. */
async function write(id: string, body: string, who: Who = 'layla'): Promise<Note> {
  t.clock.now += 60_000;
  const res = await send('POST', `${id}/notes`, who, { body });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Note>();
}
const change = (id: string, note: string, who: Who, body: string) =>
  send('PUT', `${id}/notes/${note}`, who, { body });
const remove = (id: string, note: string, who: Who) =>
  t.request('DELETE', `${base}/${id}/notes/${note}`, as(who));
async function read(id: string, who: Who = 'layla', before?: string): Promise<NotePage> {
  const query = before === undefined ? '' : `?before=${before}`;
  const res = await t.request('GET', `${base}/${id}/notes${query}`, as(who));
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  return res.json<NotePage>();
}
const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string> } }>().error;
const rows = () => t.db.select().from(customerNotes).orderBy(customerNotes.createdAt);
/** The refusals logged while `act` runs, oldest first. */
async function refusalsDuring(act: () => Promise<void>) {
  const before = new Set((await t.stored('access_denied')).map((event) => event.id));
  await act();
  return (await t.stored('access_denied')).filter((event) => !before.has(event.id));
}

describe('writing and reading notes', () => {
  it('records the author and the time from the session, newest first, for every role', async () => {
    const id = await addCustomer();
    const first = await write(id, 'Ring före 9.\r\nFråga efter Åsa.', 'layla');
    const firstAt = new Date(t.clock.now).toISOString();
    await write(id, 'Wants a new quote.', 'johan');
    await write(id, 'Paid in full.', 'astrid');
    expect(first).toEqual({
      id: first.id,
      body: 'Ring före 9.\nFråga efter Åsa.',
      author: 'Layla Haddad',
      mine: true,
      createdAt: firstAt,
      editedAt: null,
    });
    const seen = await read(id, 'layla');
    expect(seen.next).toBeNull();
    expect(seen.notes.map(({ author, mine }) => [author, mine])).toEqual([
      ['Astrid Lindqvist', false],
      ['Johan Ek', false],
      ['Layla Haddad', true],
    ]);
    expect(seen.notes[2]).toEqual(first);
    // Nobody's ID goes to the browser.
    expect(JSON.stringify(seen)).not.toContain(people.johan.id);
  });

  it('doesn’t count as a change to the customer, so nobody’s edit is refused over it', async () => {
    const id = await addCustomer();
    const [before] = await t.db.select().from(customers).where(eq(customers.id, id));
    await write(id, 'Called back.');
    const [after] = await t.db.select().from(customers).where(eq(customers.id, id));
    expect(after).toEqual(before);
  });

  it('refuses a text that isn’t one, and a note that names its author, time or company', async () => {
    const id = await addCustomer();
    const note = await write(id, 'Kept');
    for (const [payload, fields] of [
      [{ body: '' }, { 'body.body': 'too_small' }],
      [{ body: ' \n ' }, { 'body.body': 'too_small' }],
      [{ body: 'a'.repeat(maxNoteLength + 1) }, { 'body.body': 'too_big' }],
      [{ body: 'Paid\u0000' }, { 'body.body': 'custom' }],
      [{}, { 'body.body': 'invalid_type' }],
      [{ body: 'Hi', authorUserId: people.astrid.id }, { body: 'unrecognized_keys' }],
      [{ body: 'Hi', author: 'Astrid Lindqvist' }, { body: 'unrecognized_keys' }],
      [{ body: 'Hi', createdAt: '2020-01-01T00:00:00.000Z' }, { body: 'unrecognized_keys' }],
      [{ body: 'Hi', companyId: randomUUID() }, { body: 'unrecognized_keys' }],
    ] as const) {
      for (const res of [
        await send('POST', `${id}/notes`, 'layla', payload),
        await send('PUT', `${id}/notes/${note.id}`, 'layla', payload),
      ]) {
        expect([payload, res.statusCode, errorOf(res).fields]).toEqual([payload, 422, fields]);
      }
    }
    expect((await read(id)).notes).toEqual([note]);
  });

  it('stores script and SQL as plain text', async () => {
    const id = await addCustomer();
    const body = `<img src=x onerror="alert(1)">'); DROP TABLE customer_notes; --`;
    await write(id, body);
    expect((await read(id)).notes[0]?.body).toBe(body);
  });

  it('keeps the longest note whole', async () => {
    const id = await addCustomer();
    const body = '€'.repeat(maxNoteLength);
    await write(id, body);
    expect((await read(id)).notes[0]?.body).toBe(body);
  });

  it('answers 404 for a customer who doesn’t exist, and a note that isn’t on them', async () => {
    const id = await addCustomer();
    const other = await addCustomer('Omar Haddadi');
    const note = await write(id, 'Mine');
    const missing = randomUUID();
    for (const res of [
      await t.request('GET', `${base}/${missing}/notes`, as('astrid')),
      await send('POST', `${missing}/notes`, 'astrid', { body: 'Hi' }),
      await change(missing, note.id, 'layla', 'Hi'),
      await remove(missing, note.id, 'layla'),
      await change(id, missing, 'layla', 'Hi'),
      await remove(id, missing, 'layla'),
      // Their own note, under another customer's address.
      await change(other, note.id, 'layla', 'Hi'),
      await remove(other, note.id, 'layla'),
    ]) {
      expect([res.statusCode, errorOf(res).code]).toEqual([404, 'NOT_FOUND']);
    }
    expect((await read(other)).notes).toEqual([]);
    expect((await read(id)).notes).toEqual([note]);
  });
});

describe('changing and deleting notes (ADM-1)', () => {
  it('lets the author change their own, and says when', async () => {
    const id = await addCustomer();
    const note = await write(id, 'Ring före 9.');
    t.clock.now += 60_000;
    const res = await change(id, note.id, 'layla', 'Ring före 10.');
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const changed = res.json<Note>();
    expect(changed).toEqual({
      ...note,
      body: 'Ring före 10.',
      editedAt: new Date(t.clock.now).toISOString(),
    });
    expect((await read(id)).notes).toEqual([changed]);
  });

  it('isn’t “edited” by saving the same text again', async () => {
    const id = await addCustomer();
    const note = await write(id, 'Ring före 9.');
    t.clock.now += 60_000;
    const res = await change(id, note.id, 'layla', '  Ring före 9.\n');
    expect([res.statusCode, res.json()]).toEqual([200, note]);
  });

  it('refuses everyone else’s changes, an Owner’s too, and logs who tried', async () => {
    const id = await addCustomer();
    const note = await write(id, 'Complained about the invoice.');
    const events = await refusalsDuring(async () => {
      for (const who of ['elin', 'johan', 'astrid'] as const) {
        t.clock.now += 1000;
        const res = await change(id, note.id, who, 'All fine.');
        expect([who, res.statusCode, errorOf(res).code]).toEqual([who, 403, 'FORBIDDEN']);
      }
    });
    expect((await read(id)).notes).toEqual([note]);
    expect(events.map((event) => [event.userId, event.outcome, event.details])).toEqual(
      (['elin', 'johan', 'astrid'] as const).map((who) => [
        people[who].id,
        'blocked',
        { reason: 'not-the-author' },
      ]),
    );
  });

  it('lets the author, a Manager and an Owner delete one, and no other Employee', async () => {
    const id = await addCustomer();
    const note = await write(id, 'Complained about Elin.');
    const events = await refusalsDuring(async () => {
      const refused = await remove(id, note.id, 'elin');
      expect([refused.statusCode, errorOf(refused).code]).toEqual([403, 'FORBIDDEN']);
    });
    expect(events.map((event) => event.userId)).toEqual([people.elin.id]);
    expect((await read(id)).notes).toEqual([note]);

    for (const who of ['layla', 'johan', 'astrid'] as const) {
      const one = await write(id, `For ${who} to delete`);
      const res = await remove(id, one.id, who);
      expect([who, res.statusCode, res.body]).toEqual([who, 204, '']);
      expect((await remove(id, one.id, who)).statusCode).toBe(404);
    }
    expect((await read(id)).notes).toEqual([note]);
  });

  it('refuses a change sent from another site, without the CSRF token (SES-3)', async () => {
    const id = await addCustomer();
    const note = await write(id, 'Kept');
    const refused = [];
    for (const [method, path] of [
      ['POST', `${id}/notes`],
      ['PUT', `${id}/notes/${note.id}`],
      ['DELETE', `${id}/notes/${note.id}`],
    ] as const) {
      const res = await t.app.inject({
        method,
        url: `${base}/${path}`,
        remoteAddress: '10.99.0.1',
        headers: { cookie: session.layla, origin: t.config.appOrigin },
        ...(method === 'DELETE' ? {} : { payload: { body: 'Forged' } }),
      });
      refused.push([res.statusCode, errorOf(res).code]);
    }
    expect(refused).toEqual(refused.map(() => [403, 'CSRF_INVALID']));
    expect((await read(id)).notes).toEqual([note]);
  });
});

describe('an archived customer', () => {
  it('keeps their notes readable, and refuses every change until they’re restored', async () => {
    const id = await addCustomer();
    const note = await write(id, 'Moved abroad.');
    await setStatus(id, 'archived');
    for (const res of [
      await send('POST', `${id}/notes`, 'astrid', { body: 'One more' }),
      await change(id, note.id, 'layla', 'Changed'),
      await remove(id, note.id, 'layla'),
      await remove(id, note.id, 'astrid'),
    ]) {
      expect([res.statusCode, errorOf(res).code]).toEqual([409, 'CUSTOMER_ARCHIVED']);
    }
    // What someone may not do stays 403, whatever the customer's status.
    expect((await change(id, note.id, 'elin', 'Changed')).statusCode).toBe(403);
    expect((await read(id)).notes).toEqual([note]);

    await setStatus(id, 'active');
    expect((await remove(id, note.id, 'layla')).statusCode).toBe(204);
  });
});

describe('pages', () => {
  it('hold 20 each, with every note once, even when they share a time', async () => {
    const id = await addCustomer();
    const at = new Date('2026-12-01T09:00:00.000Z');
    await t.db.insert(customerNotes).values(
      Array.from({ length: 45 }, (_, i) => ({
        id: randomUUID(),
        companyId,
        customerId: id,
        authorUserId: people.layla.id,
        body: `Note ${i}`,
        // Three moments, so the pages end in the middle of one.
        createdAt: new Date(at.getTime() + (i % 3) * 1000),
      })),
    );
    const pages: NotePage[] = [await read(id)];
    for (let next = pages[0]?.next; next != null; next = pages.at(-1)?.next) {
      pages.push(await read(id, 'layla', next));
    }
    expect(pages.map((page) => page.notes.length)).toEqual([20, 20, 5]);
    const all = pages.flatMap((page) => page.notes);
    expect(new Set(all.map((note) => note.id)).size).toBe(45);
    const times = all.map((note) => note.createdAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it('refuse a cursor that isn’t one, and filters there aren’t', async () => {
    const id = await addCustomer();
    for (const query of ['before=1', "before=1' OR 1=1", 'author=x', 'limit=1000']) {
      const res = await t.request('GET', `${base}/${id}/notes?${encodeURI(query)}`, as('layla'));
      expect([query, res.statusCode]).toEqual([query, 422]);
    }
  });
});

describe('authors', () => {
  it('show by their current name, and as nobody once their account is gone', async () => {
    const id = await addCustomer();
    await join('sven', 'Sven Falk', 'employee');
    await write(id, 'Prefers email.', 'sven');
    await t.db.update(users).set({ name: 'Sven Berg' }).where(eq(users.id, people.sven.id));
    expect((await read(id, 'johan')).notes[0]?.author).toBe('Sven Berg');

    await t.db.delete(memberships).where(eq(memberships.userId, people.sven.id));
    await t.db.delete(users).where(eq(users.id, people.sven.id));
    expect((await read(id, 'johan')).notes[0]).toMatchObject({
      body: 'Prefers email.',
      author: null,
      mine: false,
    });
    expect((await rows())[0]?.authorUserId).toBeNull();
    // Nobody can change it any more. A Manager can still delete it.
    const [note] = (await read(id)).notes;
    expect((await change(id, note?.id ?? '', 'elin', 'Mine now')).statusCode).toBe(403);
    expect((await remove(id, note?.id ?? '', 'elin')).statusCode).toBe(403);
    expect((await remove(id, note?.id ?? '', 'johan')).statusCode).toBe(204);
  });
});

describe('at the same moment', () => {
  it('many people’s notes on one customer are all saved', async () => {
    const id = await addCustomer();
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        send('POST', `${id}/notes`, i % 2 === 0 ? 'layla' : 'elin', { body: `Note ${i}` }),
      ),
    );
    expect(answers.map((res) => res.statusCode)).toEqual(answers.map(() => 201));
    expect((await rows()).map((row) => row.body).sort()).toEqual(
      Array.from({ length: 20 }, (_, i) => `Note ${i}`).sort(),
    );
  });

  it('a note written while the customer is deleted finds them gone', async () => {
    for (const act of ['add', 'edit', 'remove'] as const) {
      const id = await addCustomer();
      const note = await write(id, 'The first');
      const res = await deleteCustomerDuring(t.db, { companyId, customerId: id }, () => {
        if (act === 'add') return send('POST', `${id}/notes`, 'layla', { body: 'Too late' });
        if (act === 'edit') return change(id, note.id, 'layla', 'Too late');
        return remove(id, note.id, 'layla');
      });
      // Changing or deleting one doesn't need the company's row, so it may finish first.
      const allowed = { add: [404], edit: [200, 404], remove: [204, 404] }[act];
      expect(allowed, act).toContain(res.statusCode);
      expect(await rows()).toEqual([]);
    }
  });

  it('a note and archiving take turns', async () => {
    const id = await addCustomer();
    const [archived, ...added] = await Promise.all([
      send('POST', `${id}/status`, 'johan', { status: 'archived' }),
      ...Array.from({ length: 8 }, (_, i) =>
        send('POST', `${id}/notes`, 'layla', { body: `Late ${i}` }),
      ),
    ]);
    expect(archived.statusCode).toBe(200);
    const statuses = added.map((res) => res.statusCode);
    for (const status of statuses) expect([201, 409]).toContain(status);
    expect(await rows()).toHaveLength(statuses.filter((status) => status === 201).length);
  });
});

describe('the logs (LOG-2)', () => {
  it('hold no note’s text, whatever happened to it', async () => {
    const id = await addCustomer();
    const note = await write(id, 'Allergic-to-nuts-and-shy');
    await change(id, note.id, 'layla', 'Rather-private-remark');
    await change(id, note.id, 'elin', 'Refused-private-remark');
    await send('POST', `${id}/notes`, 'layla', { body: 'Forged-remark', author: 'x' });
    await read(id);
    await remove(id, note.id, 'johan');
    const logged = t.logText();
    expect(logged.length).toBeGreaterThan(100);
    for (const secret of ['nuts', 'private', 'Forged', 'Layla Haddad']) {
      expect(logged).not.toContain(secret);
    }
  });
});
