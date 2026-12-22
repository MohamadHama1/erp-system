// The list with 10,000 customers (SPEC-customers §12 and §18, T32): the first page, a search, a tag
// filter, a sorting and the tags each answer within 300 ms, 95 times out of 100, through the real
// routes. Another company has as many, so the time includes keeping them apart. All made up.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIdentityApp, type IdentityApp } from '../../../../tests/setup/identity-app.ts';
import type { CustomerPage, CustomerSearch } from '../../../shared/customers/customer.ts';
import { tagKey } from '../../../shared/customers/customer.ts';
import { customers, customerTags } from '../../db/schema/index.ts';

const perCompany = 10_000;
const budgetMs = 300;
const runs = 20;

let t: IdentityApp;
let session: string;
let made: Made[];

const firstNames = ['Åsa', 'Björn', 'Clara', 'Dörte', 'Erik', 'Fatima', 'Göran', 'Hülya', 'Ida'];
const lastNames = ['Ström', 'Müller', 'Öberg', 'Haddad', 'Schäfer', 'Lind', 'Åkesson', 'Zieliński'];
const cities = ['Malmö', 'Köln', 'Göteborg', 'München', 'Lund', 'Aarhus', null];
const tags = ['VIP', 'Stammis', 'Bygg', 'Kafé', 'Utland', 'Nyhetsbrev', 'Avtal', 'Garten'];
const pick = <T>(from: readonly T[], i: number): T => from[i % from.length] as T;

interface Made {
  name: string;
  contactPerson: string | null;
  phone: string;
  tags: string[];
  archived: boolean;
}

/** Fills a company, and says who was made, so each search can be counted without the database. */
async function fill(companyId: string): Promise<Made[]> {
  const at = Date.now();
  const tagsOf = (i: number) => [...new Set([pick(tags, i), pick(tags, i * 3 + 1)])];
  const rows = Array.from({ length: perCompany }, (_, i) => ({
    id: randomUUID(),
    companyId,
    kind: i % 3 === 0 ? ('company' as const) : ('person' as const),
    name: `${pick(firstNames, i)} ${pick(lastNames, i * 7)} ${i}`,
    contactPerson: i % 3 === 0 ? `${pick(firstNames, i * 5)} ${pick(lastNames, i)}` : null,
    email: `customer${i}@speed.example`,
    phone: `070-174 ${String(i % 100).padStart(2, '0')} ${String(i % 89).padStart(2, '0')}`,
    city: pick(cities, i * 3),
    country: 'SE',
    // One in ten is archived.
    archivedAt: i % 10 === 0 ? new Date(at) : null,
    createdAt: new Date(at - i * 60_000),
    updatedAt: new Date(at - i * 60_000),
  }));
  for (let start = 0; start < rows.length; start += 1000) {
    const batch = rows.slice(start, start + 1000);
    await t.db.insert(customers).values(batch);
    await t.db.insert(customerTags).values(
      batch.flatMap((row, i) =>
        tagsOf(start + i).map((tag) => ({
          id: randomUUID(),
          companyId,
          customerId: row.id,
          tag,
          tagKey: tagKey(tag),
        })),
      ),
    );
  }
  return rows.map((row, i) => ({ ...row, tags: tagsOf(i), archived: row.archivedAt !== null }));
}

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  const companyId = await t.addCompany('nordvik-lund', 'Nordvik & Lund AB');
  const otherId = await t.addCompany('bergmann-haustechnik', 'Bergmann Haustechnik GmbH');
  const layla = await t.addPerson('Layla Haddad', 'layla@nordvik-lund.example');
  await t.addMember(companyId, layla.id, 'employee');
  session = await t.signIn('nordvik-lund', layla);
  made = await fill(companyId);
  await fill(otherId);
}, 60_000);

afterAll(async () => {
  await t.close();
});

const base = '/api/c/nordvik-lund/customers';
const plain: CustomerSearch = {
  search: '',
  tag: null,
  kind: null,
  archived: false,
  sort: 'name',
  direction: 'asc',
  language: 'sv',
  page: 1,
};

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

describe('10,000 customers', () => {
  const named = (who: Made, name: string) =>
    who.name.includes(name) || who.contactPerson?.includes(name) === true;

  // Each with who it must find: the other company's customers never count.
  it.each<[string, Partial<CustomerSearch>, (who: Made) => boolean]>([
    ['the first page', {}, () => true],
    ['the last page', { page: 180 }, () => true],
    ['a search', { search: 'muller' }, (who) => named(who, 'Müller')],
    [
      'a search by phone number',
      { search: '0701742' },
      (who) => who.phone.replace(/\D/g, '').includes('701742'),
    ],
    ['a search nobody matches', { search: 'zzz' }, () => false],
    ['a tag', { tag: 'vip' }, (who) => who.tags.includes('VIP')],
    [
      'a tag and a search, by city',
      { tag: 'VIP', search: 'haddad', sort: 'city' },
      (who) => who.tags.includes('VIP') && named(who, 'Haddad'),
    ],
  ])('%s within 300 ms (p95)', async (name, more, matches) => {
    const ask = () =>
      t.request('POST', `${base}/search`, { cookies: [session], payload: { ...plain, ...more } });
    const { total } = (await ask()).json<CustomerPage>();
    expect(total).toBe(made.filter((who) => !who.archived && matches(who)).length);
    const time = await p95(ask);
    expect(time, `${name}: ${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });

  it('the tags within 300 ms (p95)', async () => {
    const time = await p95(() => t.request('GET', `${base}/tags`, { cookies: [session] }));
    expect(time).toBeLessThan(budgetMs);
  });
});
