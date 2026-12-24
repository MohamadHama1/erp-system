// Customers against the test database (SPEC-customers §3, §4, §7 to §9, §11, §12, T32): who may read
// and change them (ADM-1), the fields' 422s (INP-1), the VAT ID encrypted, tied to its row and kept
// from Employees (DB-3), search, filters, sorting and paging, tags in different spellings, two
// people editing at once, archived customers, and no name or search text in the logs (LOG-2). The
// cross-company half is tests/tenancy.db.test.ts, and export and deletion are in
// personal-data.db.test.ts. Everyone here is made up.
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { deleteCustomerDuring } from '../../../../tests/setup/clash.ts';
import type {
  Customer,
  CustomerInput,
  CustomerPage,
  CustomerSearch,
  CustomerTags,
} from '../../../shared/customers/customer.ts';
import { emptyCustomer } from '../../../shared/customers/customer.ts';
import { customers, customerTags } from '../../db/schema/index.ts';
import { escapeLike } from '../../db/search.ts';
import { phoneDigits } from './store.ts';

const workspace = 'nordvik-lund';
const base = `/api/c/${workspace}/customers`;

let t: IdentityApp;
let companyId: string;
const people = {} as Record<'astrid' | 'johan' | 'layla', Person>;
const session = {} as Record<'astrid' | 'johan' | 'layla', string>;

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  companyId = await t.addCompany(workspace, 'Nordvik & Lund AB');
  const add = async (
    key: keyof typeof people,
    name: string,
    role: 'owner' | 'manager' | 'employee',
  ) => {
    people[key] = await t.addPerson(name, `${key}@nordvik-lund.example`);
    await t.addMember(companyId, people[key].id, role);
    session[key] = await t.signIn(workspace, people[key]);
  };
  await add('astrid', 'Astrid Lindqvist', 'owner');
  await add('johan', 'Johan Ek', 'manager');
  await add('layla', 'Layla Haddad', 'employee');
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await t.db.delete(customerTags);
  await t.db.delete(customers);
  t.clock.now = Date.now();
});

const bygg: CustomerInput = {
  ...emptyCustomer('DK'),
  kind: 'company',
  name: 'Öresund Bygg ApS',
  contactPerson: 'Mette Holm',
  email: 'mette@oresund-bygg.example',
  phone: '+45 32 12 34 56',
  street: 'Havnegade 4',
  street2: '2. sal',
  postalCode: '1058',
  city: 'København',
  vatId: 'DK12345678',
  tags: ['VIP', 'Bygg'],
};
const person = (name: string, more: Partial<CustomerInput> = {}): CustomerInput => ({
  ...emptyCustomer('SE'),
  name,
  ...more,
});

const as = (who: keyof typeof session) => ({ cookies: [session[who]] });
const post = (path: string, payload: object, who: keyof typeof session = 'johan') =>
  t.request('POST', `${base}${path}`, { ...as(who), payload });
const get = (path: string, who: keyof typeof session = 'johan') =>
  t.request('GET', `${base}${path}`, as(who));
const put = (id: string, payload: object, who: keyof typeof session = 'johan') =>
  t.request('PUT', `${base}/${id}`, { ...as(who), payload });

async function add(input: CustomerInput): Promise<Customer> {
  const res = await post('', input);
  expect(res.statusCode, res.body).toBe(201);
  // Each a second after the last, so "date added" has an order.
  t.clock.now += 1000;
  return res.json<Customer>();
}

const everything: CustomerSearch = {
  search: '',
  tag: null,
  kind: null,
  archived: false,
  sort: 'name',
  direction: 'asc',
  language: 'en',
  page: 1,
};
async function search(more: Partial<CustomerSearch> = {}, who: keyof typeof session = 'johan') {
  const res = await post('/search', { ...everything, ...more }, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<CustomerPage>();
}
const names = async (more: Partial<CustomerSearch> = {}) =>
  (await search(more)).items.map((item) => item.name);

/** A customer as the page sends it back: what the form has, and the version it started from. */
function saveOf(customer: Customer, change: Partial<CustomerInput> = {}) {
  const { id, archivedAt, createdAt, ...rest } = customer;
  void [id, archivedAt, createdAt];
  return { ...rest, ...change };
}

const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string> } }>().error;

describe('adding and reading a customer', () => {
  it('keeps every field, and gives it back', async () => {
    const res = await post('', bygg);
    expect(res.statusCode).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const created = res.json<Customer>();
    const { tags, ...details } = bygg;
    void tags;
    expect(created).toMatchObject({ ...details, tags: ['Bygg', 'VIP'], archivedAt: null });
    expect(created.createdAt).toBe(created.updatedAt);
    const read = await get(`/${created.id}`);
    expect(read.json()).toEqual(created);
    expect(read.headers['cache-control']).toBe('no-store');
  });

  it('needs only a name, and answers 422 with the field’s code for anything wrong', async () => {
    expect((await post('', person('Anna Berg'))).statusCode).toBe(201);
    const refused = await post('', {
      ...bygg,
      name: '',
      email: 'nope',
      country: 'SE',
      postalCode: '1058',
      vatId: 'SE850100123801',
    });
    expect([refused.statusCode, errorOf(refused).fields]).toEqual([
      422,
      {
        'body.name': 'too_small',
        'body.email': 'invalid_format',
        'body.postalCode': 'format',
        'body.vatId': 'check-digit',
      },
    ]);
    expect((await post('', { ...bygg, personnummer: '850100-1237' })).statusCode).toBe(422);
    expect((await post('', { name: 'No other fields' })).statusCode).toBe(422);
    expect(await names()).toEqual(['Anna Berg']);
  });

  it('answers 404 for one that doesn’t exist, on every route', async () => {
    const id = randomUUID();
    const save = { ...bygg, updatedAt: new Date().toISOString() };
    const answers = await Promise.all([
      get(`/${id}`),
      put(id, save),
      post(`/${id}/status`, { status: 'archived' }),
    ]);
    expect(answers.map((res) => res.statusCode)).toEqual([404, 404, 404]);
    expect((await get('/not-an-id')).statusCode).toBe(422);
  });

  it('stores script and SQL as plain text', async () => {
    const name = `<img src=x onerror=alert(1)>' OR 1=1 --`;
    const created = await add(person(name, { city: "'); DROP TABLE customers; --" }));
    expect((await get(`/${created.id}`)).json()).toMatchObject({ name });
    expect(await names({ search: "' OR 1=1 --" })).toEqual([name]);
  });
});

describe('who may do what (ADM-1, SES-3)', () => {
  it('lets an Employee read the list and a customer, without the VAT ID', async () => {
    const created = await add(bygg);
    const list = await search({}, 'layla');
    expect(list.items.map((item) => item.name)).toEqual([bygg.name]);
    const read = await get(`/${created.id}`, 'layla');
    expect(read.statusCode).toBe(200);
    expect(read.json<Customer>()).not.toHaveProperty('vatId');
    expect(read.json<Customer>().phone).toBe(bygg.phone);
    // Nor does the list give it to anyone.
    expect(JSON.stringify(await search())).not.toContain('DK12345678');
    for (const who of ['astrid', 'johan'] as const) {
      expect((await get(`/${created.id}`, who)).json<Customer>().vatId).toBe('DK12345678');
    }
  });

  it('refuses an Employee’s changes, and changes nothing', async () => {
    const created = await add(bygg);
    const answers = [
      await post('', person('Someone new'), 'layla'),
      await put(created.id, saveOf(created, { name: 'Changed' }), 'layla'),
      await post(`/${created.id}/status`, { status: 'archived' }, 'layla'),
    ];
    expect(answers.map((res) => [res.statusCode, errorOf(res).code])).toEqual(
      answers.map(() => [403, 'FORBIDDEN']),
    );
    expect((await get(`/${created.id}`)).json()).toEqual(created);
    expect(await names()).toEqual([bygg.name]);
  });

  it('refuses a change sent from another site, without the CSRF token', async () => {
    const created = await add(bygg);
    const attempts = [
      ['POST', base, person('From elsewhere')],
      ['PUT', `${base}/${created.id}`, saveOf(created, { name: 'From elsewhere' })],
      ['POST', `${base}/${created.id}/status`, { status: 'archived' }],
      ['POST', `${base}/search`, everything],
    ] as const;
    for (const [method, url, payload] of attempts) {
      const res = await t.app.inject({
        method,
        url,
        payload,
        headers: { cookie: session.johan, origin: 'https://elsewhere.example' },
      });
      expect([url, res.statusCode]).toEqual([url, 403]);
    }
    expect((await get(`/${created.id}`)).json()).toEqual(created);
  });
});

describe('the VAT ID in the database (DB-3)', () => {
  const rowOf = async (id: string) => {
    const [row] = await t.db.select().from(customers).where(eq(customers.id, id));
    if (row === undefined) throw new Error('no such row');
    return row;
  };

  it('is ciphertext', async () => {
    const { id } = await add(bygg);
    const row = await rowOf(id);
    expect(row.vatId).toMatch(/^v1:/);
    expect(JSON.stringify(row)).not.toContain('12345678');
  });

  it('can’t be swapped with another customer’s', async () => {
    const one = await add(bygg);
    const two = await add({ ...bygg, name: 'Another company', vatId: 'DK87654321' });
    const [first, second] = [await rowOf(one.id), await rowOf(two.id)];
    await t.db.update(customers).set({ vatId: second.vatId }).where(eq(customers.id, one.id));
    await t.db.update(customers).set({ vatId: first.vatId }).where(eq(customers.id, two.id));
    for (const { id } of [one, two]) {
      const res = await get(`/${id}`);
      expect(res.statusCode).toBe(500);
      expect(res.body).not.toContain('DK');
    }
  });

  it('is gone from the row once it’s cleared', async () => {
    const created = await add(bygg);
    const saved = await put(created.id, saveOf(created, { kind: 'person' }));
    expect(saved.json()).toMatchObject({ kind: 'person', contactPerson: null, vatId: null });
    expect((await rowOf(created.id)).vatId).toBeNull();
  });
});

describe('searching (§4)', () => {
  beforeEach(async () => {
    await add(bygg);
    await add(person('Jürgen Müller', { city: 'München', phone: '(089) 99998-123' }));
    await add(person('Åsa Öberg', { city: 'Malmö', phone: '+46 70-174 06 05' }));
    await add(person('100 % Kaffe', { email: 'hej_du@kaffe.example' }));
  });

  it.each([
    ['muller', ['Jürgen Müller']],
    ['MÜLLER', ['Jürgen Müller']],
    ['asa ob', ['Åsa Öberg']],
    ['malmo', ['Åsa Öberg']], // the city
    ['mette', ['Öresund Bygg ApS']], // the contact person
    ['oresund-bygg.example', ['Öresund Bygg ApS']], // the email
    ['kobenhavn', ['Öresund Bygg ApS']], // ø is an o with a stroke
    ['  müller  ', ['Jürgen Müller']],
    ['nobody', []],
  ])('%j finds %j', async (text, expected) => {
    expect(await names({ search: text })).toEqual(expected);
  });

  it.each([
    ['070-174 06 05', ['Åsa Öberg']],
    ['0701740605', ['Åsa Öberg']],
    ['+46 70 174', ['Åsa Öberg']],
    ['0046701740605', ['Åsa Öberg']],
    ['08999998', ['Jürgen Müller']],
    ['3212', ['Öresund Bygg ApS']],
  ])('finds a phone number however it’s written: %j', async (text, expected) => {
    expect(await names({ search: text })).toEqual(expected);
  });

  it.each([
    ['%', ['100 % Kaffe']],
    ['_', ['100 % Kaffe']],
    ['!', []],
    ['\\', []],
    ['%ll%', []],
  ])('takes %j as an ordinary character, not a wildcard (INP-3)', async (text, expected) => {
    expect(await names({ search: text })).toEqual(expected);
  });

  it('never finds a customer by their VAT ID', async () => {
    expect(await names({ search: 'DK12345678' })).toEqual([]);
    expect(await names({ search: 'v1:' })).toEqual([]);
  });

  it('refuses a sorting, a page and a field that aren’t on the list', async () => {
    for (const wrong of [
      { sort: 'vat_id' },
      { sort: 'name desc; DROP TABLE customers' },
      { page: 0 },
      { limit: 1000 },
      { search: 'x'.repeat(101) },
    ]) {
      const res = await post('/search', { ...everything, ...wrong });
      expect([JSON.stringify(wrong), res.statusCode]).toEqual([JSON.stringify(wrong), 422]);
    }
  });

  it('keeps names and search text out of the logs (LOG-2)', async () => {
    const created = await add(person('Hemlig Kundsson', { email: 'hemlig@kundsson.example' }));
    await search({ search: 'hemlig' });
    await put(created.id, saveOf(created, { city: 'Hemligstad' }));
    await post('', person('', { city: 'Hemligstad' })); // a 422
    expect(t.logText()).toContain('/customers/search');
    expect(t.logText().toLowerCase()).not.toContain('hemlig');
    expect(t.logText()).not.toContain('kundsson');
  });
});

describe('the text of a search', () => {
  it('has LIKE’s own signs escaped', () => {
    expect(escapeLike('50% off_now!')).toBe('50!% off!_now!!');
  });

  it('is a phone number when it’s only digits and the signs between them', () => {
    expect(phoneDigits('070-174 06')).toBe('7017406');
    expect(phoneDigits('+46 (0)70')).toBe('46070');
    expect(phoneDigits('00')).toBeUndefined();
    expect(phoneDigits('12')).toBeUndefined();
    expect(phoneDigits('Storgatan 123')).toBeUndefined();
    expect(phoneDigits('')).toBeUndefined();
  });
});

describe('sorting (§4)', () => {
  beforeEach(async () => {
    for (const [name, city] of [
      ['Zeta', 'Örebro'],
      ['Ärla', 'Ystad'],
      ['Ast', null],
      ['Örn', 'Aachen'],
      ['Åke', 'Århus'],
      ['Über', 'Oslo'],
      ['oskar', 'Zürich'],
    ] as const) {
      await add(person(name, { city }));
    }
  });

  it('puts å, ä and ö last in Swedish', async () => {
    const swedish = ['Ast', 'oskar', 'Über', 'Zeta', 'Åke', 'Ärla', 'Örn'];
    expect(await names({ language: 'sv' })).toEqual(swedish);
    expect(await names({ language: 'sv', direction: 'desc' })).toEqual(swedish.toReversed());
  });

  it('puts ä with a and ö with o in German, and in English and Arabic', async () => {
    const german = ['Åke', 'Ärla', 'Ast', 'Örn', 'oskar', 'Über', 'Zeta'];
    for (const language of ['de', 'en', 'ar'] as const) {
      expect(await names({ language })).toEqual(german);
    }
  });

  it('sorts by city, with no city last either way', async () => {
    const cities = async (more: Partial<CustomerSearch>) =>
      (await search({ sort: 'city', ...more })).items.map((item) => item.city);
    expect(await cities({ language: 'sv' })).toEqual([
      'Aachen',
      'Oslo',
      'Ystad',
      'Zürich',
      'Århus',
      'Örebro',
      null,
    ]);
    expect(await cities({ language: 'de', direction: 'desc' })).toEqual([
      'Zürich',
      'Ystad',
      'Oslo',
      'Örebro',
      'Århus',
      'Aachen',
      null,
    ]);
  });

  it('sorts by the date added', async () => {
    const added = ['Zeta', 'Ärla', 'Ast', 'Örn', 'Åke', 'Über', 'oskar'];
    expect(await names({ sort: 'added' })).toEqual(added);
    expect(await names({ sort: 'added', direction: 'desc' })).toEqual(added.toReversed());
  });
});

describe('pages (§4)', () => {
  it('hold 50 each, with the total, and nobody twice even when names are the same', async () => {
    const at = new Date(t.clock.now);
    await t.db.insert(customers).values(
      Array.from({ length: 120 }, () => ({
        id: randomUUID(),
        companyId,
        kind: 'person' as const,
        name: 'Anna Andersson',
        country: 'SE',
        createdAt: at,
        updatedAt: at,
      })),
    );
    const pages = [await search(), await search({ page: 2 }), await search({ page: 3 })];
    expect(pages.map((page) => [page.page, page.items.length, page.total])).toEqual([
      [1, 50, 120],
      [2, 50, 120],
      [3, 20, 120],
    ]);
    expect(new Set(pages.flatMap((page) => page.items.map((item) => item.id))).size).toBe(120);
    expect(await search({ page: 4 })).toEqual({ items: [], total: 120, page: 4 });
  });
});

describe('tags (§4)', () => {
  const tags = async () => (await get('/tags', 'layla')).json<CustomerTags>().tags;

  it('are one tag whatever the capitals, in the first spelling', async () => {
    await add(person('One', { tags: ['VIP'] }));
    const two = await add(person('Two', { tags: ['vip', 'Newsletter'] }));
    expect(two.tags).toEqual(['Newsletter', 'VIP']);
    expect(await tags()).toEqual([
      { tag: 'VIP', active: 2, archived: 0 },
      { tag: 'Newsletter', active: 1, archived: 0 },
    ]);
    expect(await names({ tag: 'vIp' })).toEqual(['One', 'Two']);
    expect((await search({ tag: 'newsletter' })).total).toBe(1);
  });

  it('keep words apart that differ by an accent', async () => {
    await add(person('Sheep', { tags: ['får'] }));
    await add(person('Father', { tags: ['far'] }));
    expect(await names({ tag: 'far' })).toEqual(['Father']);
    expect((await tags()).map((one) => one.tag)).toEqual(['far', 'får']);
  });

  it('can be respelled by the only customer who has them', async () => {
    const one = await add(person('One', { tags: ['vpi'] }));
    const renamed = (await put(one.id, saveOf(one, { tags: ['Vpi'] }))).json<Customer>();
    expect(renamed.tags).toEqual(['Vpi']);
  });

  it('disappear when nobody has them any more', async () => {
    const one = await add(person('One', { tags: ['VIP', 'Old'] }));
    await put(one.id, saveOf(one, { tags: ['VIP'] }));
    expect((await tags()).map((each) => each.tag)).toEqual(['VIP']);
  });

  it('count active and archived customers apart', async () => {
    const one = await add(person('One', { tags: ['VIP'] }));
    await add(person('Two', { tags: ['VIP'] }));
    await post(`/${one.id}/status`, { status: 'archived' });
    expect(await tags()).toEqual([{ tag: 'VIP', active: 1, archived: 1 }]);
    expect(await names({ tag: 'VIP' })).toEqual(['Two']);
    expect(await names({ tag: 'VIP', archived: true })).toEqual(['One']);
  });
});

describe('filters', () => {
  it('narrow by kind, tag and search together', async () => {
    await add(bygg);
    await add({ ...bygg, name: 'Bygg i Lund', kind: 'person' });
    await add({ ...bygg, name: 'Byggmästarna', tags: [] });
    expect(await names({ kind: 'company' })).toEqual(['Byggmästarna', 'Öresund Bygg ApS']);
    expect(await names({ kind: 'person' })).toEqual(['Bygg i Lund']);
    expect(await names({ kind: 'company', tag: 'vip', search: 'bygg' })).toEqual([
      'Öresund Bygg ApS',
    ]);
  });
});

describe('two people editing at once (§3)', () => {
  it('refuses the second save instead of overwriting the first', async () => {
    const created = await add(bygg);
    const first = await put(created.id, saveOf(created, { phone: '+45 11 11 11 11' }), 'astrid');
    expect(first.statusCode).toBe(200);
    const second = await put(created.id, saveOf(created, { city: 'Odense' }));
    expect([second.statusCode, errorOf(second).code]).toEqual([409, 'CHANGED_MEANWHILE']);
    const now = (await get(`/${created.id}`)).json<Customer>();
    expect(now).toEqual(first.json());
    // Starting again from the current version works.
    expect((await put(created.id, saveOf(now, { city: 'Odense' }))).statusCode).toBe(200);
  });

  it('notices two saves within the same millisecond', async () => {
    const created = await add(bygg);
    t.clock.now = Date.parse(created.updatedAt);
    const first = await put(created.id, saveOf(created, { city: 'Odense' }));
    expect(first.json<Customer>().updatedAt > created.updatedAt).toBe(true);
    expect((await put(created.id, saveOf(created, { city: 'Aarhus' }))).statusCode).toBe(409);
  });

  it('lets only one of two saves sent at the same moment through', async () => {
    const created = await add(bygg);
    const answers = await Promise.all(
      ['Odense', 'Aarhus'].map((city) => put(created.id, saveOf(created, { city }))),
    );
    expect(answers.map((res) => res.statusCode).sort()).toEqual([200, 409]);
  });
});

describe('many people saving at once', () => {
  // Deleting tags that aren't there locks an empty stretch of the index, so two saves at the same
  // moment, even in two companies, used to wait for each other until the database gave up on one.
  it('saves every customer and their tags, without a deadlock', async () => {
    const created = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        post('', person(`Customer ${i}`, { tags: ['Stammis', `Tag ${i}`] })),
      ),
    );
    expect(created.map((res) => res.statusCode)).toEqual(created.map(() => 201));

    // Then each of them saved again: a tag gone, one new, and one spelled another way.
    const changed = await Promise.all(
      created.map((res, i) => {
        const customer = res.json<Customer>();
        return put(customer.id, saveOf(customer, { tags: [`TAG ${i}`, `New ${i}`] }));
      }),
    );
    expect(changed.map((res) => res.statusCode)).toEqual(changed.map(() => 200));
    for (const [i, res] of changed.entries()) {
      expect(res.json<Customer>().tags).toEqual([`New ${i}`, `TAG ${i}`]);
    }
    expect(await t.db.select().from(customerTags)).toHaveLength(60);
  });
});

describe('changing a customer while they’re deleted (T33)', () => {
  it('finds them gone, instead of failing', async () => {
    const customer = await add(person('Anna Berg'));
    const res = await deleteCustomerDuring(t.db, { companyId, customerId: customer.id }, () =>
      put(customer.id, saveOf(customer, { tags: ['VIP'] })),
    );
    expect([res.statusCode, errorOf(res).code]).toEqual([404, 'NOT_FOUND']);
    expect(await t.db.$count(customerTags)).toBe(0);
  });

  it('archiving waits for the deletion, and finds them gone too', async () => {
    const customer = await add(person('Anna Berg'));
    const { running } = await t.db.transaction(async (tx) => {
      await tx.delete(customers).where(eq(customers.id, customer.id));
      const archiving = post(`/${customer.id}/status`, { status: 'archived' });
      await wait(250); // it now waits for the customer's row
      // Wrapped, so the transaction can end before the request does.
      return { running: archiving };
    });
    const res = await running;
    expect([res.statusCode, errorOf(res).code]).toEqual([404, 'NOT_FOUND']);
  });
});

describe('archiving (§7)', () => {
  it('hides a customer, keeps them readable, and refuses changes until they’re restored', async () => {
    const created = await add(bygg);
    const archived = await post(`/${created.id}/status`, { status: 'archived' });
    expect(archived.statusCode).toBe(200);
    expect(archived.json<Customer>().archivedAt).not.toBeNull();
    expect(await names()).toEqual([]);
    expect(await names({ archived: true })).toEqual([bygg.name]);
    expect((await get(`/${created.id}`, 'layla')).statusCode).toBe(200);

    const refused = await put(created.id, saveOf(archived.json<Customer>(), { name: 'Changed' }));
    expect([refused.statusCode, errorOf(refused).code]).toEqual([409, 'CUSTOMER_ARCHIVED']);

    const restored = await post(`/${created.id}/status`, { status: 'active' });
    expect(restored.json()).toMatchObject({ name: bygg.name, archivedAt: null });
    expect(await names()).toEqual([bygg.name]);
  });

  it('changes nothing when they already have that status', async () => {
    const created = await add(bygg);
    const again = await post(`/${created.id}/status`, { status: 'active' });
    expect(again.json()).toEqual(created);
    expect((await post(`/${created.id}/status`, { status: 'deleted' })).statusCode).toBe(422);
  });
});
