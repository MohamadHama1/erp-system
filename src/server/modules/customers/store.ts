// Reading and writing customers and their tags (SPEC-customers §3, §4, §8), always through the
// company scope (TEN-1). The VAT ID is sealed before it's written and opened after it's read, bound
// to its company, column and row, so the rest of the module only ever sees the plain value.
//
// The orders and the search name their collations rather than using the database's default, which
// differs between servers. Both are constants, picked by the reader's language from a fixed list
// (INP-3), and exist in every MariaDB and MySQL version the app could meet at the host.
import { randomUUID } from 'node:crypto';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  min,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { MySqlColumn } from 'drizzle-orm/mysql-core';
import type { Country } from '../../../shared/customers/countries.ts';
import {
  customerPageSize,
  tagKey,
  type Customer,
  type CustomerDetails,
  type CustomerPage,
  type CustomerSearch,
  type CustomerStatus,
  type CustomerTag,
} from '../../../shared/customers/customer.ts';
import { retryOnClash } from '../../db/batches.ts';
import { customers, customerTags } from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import type { CompanyScope } from '../identity/scope.ts';

type Row = typeof customers.$inferSelect;

/** Tags the filter and the suggestions list, the most used first. */
export const maxListedTags = 500;

/** Matches without capitals and accents: "muller" is "Müller" and "Malmo" is "Malmö" (§4). */
function contains(column: MySqlColumn, text: string): SQL {
  return sql`${column} collate utf8mb4_unicode_520_ci like ${`%${escapeLike(text)}%`} escape '!'`;
}

/** The text with LIKE's own signs made ordinary, so `%` finds only names with a % in them. */
export function escapeLike(text: string): string {
  return text.replace(/[!%_]/g, '!$&');
}

/**
 * The digits to look for in phone numbers, or undefined when the text isn't one. Numbers are kept as
 * they were typed, so only their digits are compared, and leading zeros don't count: 070-174 06 05
 * finds +46 70 174 06 05.
 */
export function phoneDigits(text: string): string | undefined {
  if (!/^[\d\s+()/.-]+$/.test(text)) return undefined;
  const digits = text.replace(/\D/g, '').replace(/^0+/, '');
  return digits.length >= 3 ? digits : undefined;
}

function matches(text: string): SQL | undefined {
  if (text === '') return undefined;
  const digits = phoneDigits(text);
  return or(
    contains(customers.name, text),
    contains(customers.contactPerson, text),
    contains(customers.email, text),
    contains(customers.phone, text),
    contains(customers.city, text),
    digits === undefined
      ? undefined
      : sql`regexp_replace(${customers.phone}, '[^0-9]', '') like ${`%${digits}%`}`,
  );
}

/** A text column in the reader's alphabet: å, ä and ö come last in Swedish, and with a and o elsewhere. */
function inAlphabet(column: MySqlColumn, language: CustomerSearch['language']): SQL {
  return language === 'sv'
    ? sql`${column} collate utf8mb4_swedish_ci`
    : sql`${column} collate utf8mb4_unicode_520_ci`;
}

/** The order, picked from the fixed sorts. The ID last keeps pages from overlapping. */
function orderOf({ sort, direction, language }: CustomerSearch): SQL[] {
  const way = direction === 'asc' ? asc : desc;
  const byName = inAlphabet(customers.name, language);
  switch (sort) {
    case 'name':
      return [way(byName), asc(customers.id)];
    case 'city':
      // Customers without a city come last, whichever way it's sorted.
      return [
        asc(isNull(customers.city)),
        way(inAlphabet(customers.city, language)),
        asc(byName),
        asc(customers.id),
      ];
    case 'added':
      return [way(customers.createdAt), asc(customers.id)];
  }
}

export type SaveProblem = 'not-found' | 'archived' | 'changed-meanwhile';

export function createCustomerStore(cipher: FieldCipher) {
  const sealedAt = (companyId: string, rowId: string) => ({ companyId, column: 'vat_id', rowId });
  const seal = (companyId: string, rowId: string, vatId: string | null) =>
    vatId === null ? null : cipher.encrypt(vatId, sealedAt(companyId, rowId));
  const open = (row: Row) =>
    row.vatId === null ? null : cipher.decrypt(row.vatId, sealedAt(row.companyId, row.id));

  function toCustomer(row: Row, tags: string[], withVatId: boolean): Customer {
    return {
      id: row.id,
      kind: row.kind,
      name: row.name,
      contactPerson: row.contactPerson,
      email: row.email,
      phone: row.phone,
      street: row.street,
      street2: row.street2,
      postalCode: row.postalCode,
      city: row.city,
      // Only a code from the list is ever written.
      country: row.country as Country,
      ...(withVatId ? { vatId: open(row) } : {}),
      tags,
      archivedAt: row.archivedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Each customer's tags, in the order of their keys. */
  async function tagsOf(scope: CompanyScope, ids: string[]): Promise<Map<string, string[]>> {
    const byCustomer = new Map<string, string[]>(ids.map((id) => [id, []]));
    if (ids.length === 0) return byCustomer;
    const rows = await scope
      .select({ customerId: customerTags.customerId, tag: customerTags.tag })
      .from(customerTags)
      .where(inArray(customerTags.customerId, ids))
      .orderBy(customerTags.tagKey);
    for (const row of rows) byCustomer.get(row.customerId)?.push(row.tag);
    return byCustomer;
  }

  /**
   * Writes a customer's tags, in the spelling other customers already have them in (§4). Only what
   * differs is written, each row by its own ID: deleting "all their tags" when there are none locks
   * an empty stretch of the index, and two saves at the same moment then deadlock.
   */
  async function writeTags(scope: CompanyScope, customerId: string, tags: string[]): Promise<void> {
    const had = await scope
      .select({ id: customerTags.id, key: customerTags.tagKey, tag: customerTags.tag })
      .from(customerTags)
      .where(eq(customerTags.customerId, customerId));
    const wanted = new Map(tags.map((tag) => [tagKey(tag), tag]));
    if (wanted.size > 0) {
      const others = await scope
        .select({ key: customerTags.tagKey, tag: min(customerTags.tag) })
        .from(customerTags)
        .where(
          and(
            inArray(customerTags.tagKey, [...wanted.keys()]),
            ne(customerTags.customerId, customerId),
          ),
        )
        .groupBy(customerTags.tagKey);
      for (const { key, tag } of others) if (tag !== null) wanted.set(key, tag);
    }

    const gone = had.filter(({ key }) => !wanted.has(key)).map(({ id }) => id);
    if (gone.length > 0) await scope.delete(customerTags).where(inArray(customerTags.id, gone));
    for (const { id, key, tag } of had) {
      const now = wanted.get(key);
      if (now !== undefined && now !== tag) {
        await scope.update(customerTags).set({ tag: now }).where(eq(customerTags.id, id));
      }
      wanted.delete(key);
    }
    if (wanted.size === 0) return;
    await scope
      .insert(customerTags)
      .values(
        [...wanted].map(([key, tag]) => ({ id: randomUUID(), customerId, tag, tagKey: key })),
      );
  }

  function columnsOf(companyId: string, id: string, details: CustomerDetails) {
    const { tags, vatId, ...columns } = details;
    void tags;
    return { ...columns, vatId: seal(companyId, id, vatId) };
  }

  async function read(
    scope: CompanyScope,
    id: string,
    { withVatId }: { withVatId: boolean },
  ): Promise<Customer | undefined> {
    const [row] = await scope.select().from(customers).where(eq(customers.id, id));
    if (row === undefined) return undefined;
    const tags = await tagsOf(scope, [id]);
    return toCustomer(row, tags.get(id) ?? [], withVatId);
  }

  /** The customer's row, locked until the transaction ends, so two changes take turns. */
  async function locked(scope: CompanyScope, id: string): Promise<Row | undefined> {
    const [row] = await scope.select().from(customers).where(eq(customers.id, id)).for('update');
    return row;
  }

  /** The time of a change: always later than the one before, so no two versions look the same. */
  const after = (row: Row, now: Date) =>
    new Date(Math.max(now.getTime(), row.updatedAt.getTime() + 1));

  async function reread(scope: CompanyScope, id: string): Promise<Customer> {
    const customer = await read(scope, id, { withVatId: true });
    if (customer === undefined) throw new Error('customer not found');
    return customer;
  }

  return {
    read,

    /** One page of the list, with how many match in all (§4). */
    async search(scope: CompanyScope, search: CustomerSearch): Promise<CustomerPage> {
      const where = and(
        search.archived ? isNotNull(customers.archivedAt) : isNull(customers.archivedAt),
        search.kind === null ? undefined : eq(customers.kind, search.kind),
        matches(search.search),
      );
      const rows = scope
        .select({
          id: customers.id,
          kind: customers.kind,
          name: customers.name,
          contactPerson: customers.contactPerson,
          email: customers.email,
          phone: customers.phone,
          city: customers.city,
        })
        .from(customers)
        .$dynamic();
      const matching = scope.select({ total: count() }).from(customers).$dynamic();
      if (search.tag !== null) {
        // At most one row per customer and tag, so nobody is listed twice.
        const tagged = and(
          eq(customerTags.customerId, customers.id),
          eq(customerTags.tagKey, tagKey(search.tag)),
        );
        void rows.innerJoin(customerTags, tagged);
        void matching.innerJoin(customerTags, tagged);
      }
      const [found, [counted]] = await Promise.all([
        rows
          .where(where)
          .orderBy(...orderOf(search))
          .limit(customerPageSize)
          .offset((search.page - 1) * customerPageSize),
        matching.where(where),
      ]);
      const tags = await tagsOf(
        scope,
        found.map((row) => row.id),
      );
      return {
        items: found.map((row) => ({ ...row, tags: tags.get(row.id) ?? [] })),
        total: counted?.total ?? 0,
        page: search.page,
      };
    },

    /** The company's tags, the most used first (§4). */
    async tags(scope: CompanyScope): Promise<CustomerTag[]> {
      const rows = await scope
        .select({
          tag: min(customerTags.tag),
          active: sql<string>`sum(${customers.archivedAt} is null)`,
          archived: sql<string>`sum(${customers.archivedAt} is not null)`,
        })
        .from(customerTags)
        .innerJoin(customers, eq(customers.id, customerTags.customerId))
        .groupBy(customerTags.tagKey)
        .orderBy(desc(count()), customerTags.tagKey)
        .limit(maxListedTags);
      return rows.map((row) => ({
        tag: row.tag ?? '',
        active: Number(row.active),
        archived: Number(row.archived),
      }));
    },

    create(scope: CompanyScope, details: CustomerDetails, now: Date): Promise<Customer> {
      return scope.transaction(async (tx) => {
        const id = randomUUID();
        await tx
          .insert(customers)
          .values({ id, ...columnsOf(tx.companyId, id, details), createdAt: now, updatedAt: now });
        await writeTags(tx, id, details.tags);
        return reread(tx, id);
      });
    },

    /**
     * Saves a change that started from the version of `basedOn` (§3, "Two people editing at once").
     * One that clashes with the customer's deletion runs again, and then finds them gone.
     */
    save(
      scope: CompanyScope,
      id: string,
      details: CustomerDetails,
      { basedOn, now }: { basedOn: Date; now: Date },
    ): Promise<Customer | SaveProblem> {
      return retryOnClash(() =>
        scope.transaction(async (tx) => {
          const row = await locked(tx, id);
          if (row === undefined) return 'not-found';
          if (row.archivedAt !== null) return 'archived';
          if (row.updatedAt.getTime() !== basedOn.getTime()) return 'changed-meanwhile';
          await tx
            .update(customers)
            .set({ ...columnsOf(tx.companyId, id, details), updatedAt: after(row, now) })
            .where(eq(customers.id, id));
          await writeTags(tx, id, details.tags);
          return reread(tx, id);
        }),
      );
    },

    /** Archives or restores (§7). Asking for the status it already has changes nothing. */
    setStatus(
      scope: CompanyScope,
      id: string,
      status: CustomerStatus,
      now: Date,
    ): Promise<Customer | 'not-found'> {
      return scope.transaction(async (tx) => {
        const row = await locked(tx, id);
        if (row === undefined) return 'not-found';
        const current: CustomerStatus = row.archivedAt === null ? 'active' : 'archived';
        if (current !== status) {
          await tx
            .update(customers)
            .set({ archivedAt: status === 'archived' ? now : null, updatedAt: after(row, now) })
            .where(eq(customers.id, id));
        }
        return reread(tx, id);
      });
    },

    /** Every customer, archived ones too, for the whole company's export. */
    async all(scope: CompanyScope): Promise<Customer[]> {
      const rows = await scope.select().from(customers).orderBy(customers.createdAt, customers.id);
      const tagged = new Map<string, string[]>();
      const tags = await scope.select().from(customerTags).orderBy(customerTags.tagKey);
      for (const { customerId, tag } of tags) {
        tagged.set(customerId, [...(tagged.get(customerId) ?? []), tag]);
      }
      return rows.map((row) => toCustomer(row, tagged.get(row.id) ?? [], true));
    },
  };
}
