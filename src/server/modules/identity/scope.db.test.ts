// The scoped data layer (TEN-1, SPEC-identity §4 "T18a: design and threat model"), against the
// real test database. Company A's scope must never read, count, change or delete company B's rows,
// whatever the query looks like. Every company-owned table is swept again in tests/tenancy.db.test.ts.
import { randomUUID } from 'node:crypto';
import { and, eq, ne, or, sql } from 'drizzle-orm';
import { alias, QueryBuilder } from 'drizzle-orm/mysql-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testAppLogin, testMigrateLogin, truncateAllTables } from '../../../../tests/setup/db.ts';
import { createDatabase, type DatabaseHandle } from '../../db/client.ts';
import { companies, invitations, memberships, users } from '../../db/schema/index.ts';
import { forCompany, TenantScopeError, type CompanyScope } from './scope.ts';

const now = new Date('2026-12-09T09:00:00.000Z');
let handle: DatabaseHandle;

/**
 * Company A and company B: an Owner in each, an Employee in A and a Manager in B. A person can't be
 * in both (T23a), so the joins are checked with an invitation in each company to the same address.
 */
const ids = {
  companyA: '',
  companyB: '',
  ownerA: '',
  ownerB: '',
  employeeA: '',
  managerB: '',
  /** Memberships */
  ownerInA: '',
  employeeInA: '',
  ownerInB: '',
  managerInB: '',
  /** Invitations to the same address */
  invitedInA: '',
  invitedInB: '',
};
let scopeA: CompanyScope;

async function addUser(name: string): Promise<string> {
  const id = randomUUID();
  await handle.db.insert(users).values({
    id,
    name,
    email: `${name.toLowerCase().replaceAll(' ', '.')}@scope-test.example`,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

async function addCompany(slug: string, country: 'SE' | 'DE'): Promise<string> {
  const id = randomUUID();
  await handle.db
    .insert(companies)
    .values({ id, slug, slugSkeleton: slug, name: slug, country, createdAt: now });
  return id;
}

async function addMembership(
  companyId: string,
  userId: string,
  role: 'owner' | 'manager' | 'employee',
): Promise<string> {
  const id = randomUUID();
  await handle.db.insert(memberships).values({ id, companyId, userId, role, createdAt: now });
  return id;
}

async function addInvitation(companyId: string, invitedBy: string): Promise<string> {
  const id = randomUUID();
  await handle.db.insert(invitations).values({
    id,
    companyId,
    email: 'invited.in.both@scope-test.example',
    role: 'employee',
    tokenHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
    invitedBy,
    language: 'en',
    expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60_000),
    createdAt: now,
  });
  return id;
}

/** Whether this error, or one it wraps, is MariaDB's duplicate-key error. */
function isDuplicateKey(error: unknown): boolean {
  for (let current: unknown = error; current instanceof Error; current = current.cause) {
    if ((current as { code?: string }).code === 'ER_DUP_ENTRY') return true;
  }
  return false;
}

/** Company B's memberships as they are in the database, read without any scope. */
async function rowsOfB() {
  return handle.db
    .select()
    .from(memberships)
    .where(eq(memberships.companyId, ids.companyB))
    .orderBy(memberships.id);
}

beforeAll(() => {
  handle = createDatabase(testAppLogin());
});

beforeEach(async () => {
  await truncateAllTables(testMigrateLogin());
  ids.companyA = await addCompany('scope-a', 'SE');
  ids.companyB = await addCompany('scope-b', 'DE');
  ids.ownerA = await addUser('Owner A');
  ids.ownerB = await addUser('Owner B');
  ids.employeeA = await addUser('Employee A');
  ids.managerB = await addUser('Manager B');
  ids.ownerInA = await addMembership(ids.companyA, ids.ownerA, 'owner');
  ids.employeeInA = await addMembership(ids.companyA, ids.employeeA, 'employee');
  ids.ownerInB = await addMembership(ids.companyB, ids.ownerB, 'owner');
  ids.managerInB = await addMembership(ids.companyB, ids.managerB, 'manager');
  ids.invitedInA = await addInvitation(ids.companyA, ids.ownerA);
  ids.invitedInB = await addInvitation(ids.companyB, ids.ownerB);
  scopeA = forCompany(handle.db, ids.companyA);
});

afterAll(async () => {
  await truncateAllTables(testMigrateLogin());
  await handle.close();
});

const idsOf = (rows: { id: string }[]) => rows.map((row) => row.id).sort();
const aIds = () => [ids.ownerInA, ids.employeeInA].sort();

describe('reading', () => {
  it('knows its company', () => {
    expect(scopeA.companyId).toBe(ids.companyA);
  });

  it('lists only its own company’s rows', async () => {
    expect(idsOf(await scopeA.select().from(memberships))).toEqual(aIds());
  });

  it('applies to a partial select too', async () => {
    const rows = await scopeA
      .select({ id: memberships.id, role: memberships.role })
      .from(memberships);
    expect(idsOf(rows)).toEqual(aIds());
  });

  it('finds nothing for an ID from the other company', async () => {
    expect(await scopeA.select().from(memberships).where(eq(memberships.id, ids.ownerInB))).toEqual(
      [],
    );
  });

  it('finds nothing when filtering on the other company', async () => {
    expect(
      await scopeA.select().from(memberships).where(eq(memberships.companyId, ids.companyB)),
    ).toEqual([]);
    const either = await scopeA
      .select()
      .from(memberships)
      .where(or(eq(memberships.companyId, ids.companyB), eq(memberships.companyId, ids.companyA)));
    expect(idsOf(either)).toEqual(aIds());
  });

  it('can’t be widened by a condition that is always true', async () => {
    const rows = await scopeA
      .select()
      .from(memberships)
      .where(sql`1 = 1`);
    expect(idsOf(rows)).toEqual(aIds());
  });

  it('keeps the company when .where() is given a function', async () => {
    const rows = await scopeA
      .select()
      .from(memberships)
      .where((fields) => eq(fields.role, 'owner'));
    expect(idsOf(rows)).toEqual([ids.ownerInA]);
  });

  it('keeps the company when a later .where() replaces an earlier one', async () => {
    // In $dynamic() mode Drizzle allows several .where() calls and keeps only the last one.
    // The scope adds the company to every one.
    const rows = await scopeA
      .select()
      .from(memberships)
      .$dynamic()
      .where(eq(memberships.role, 'owner'))
      .where(sql`1 = 1`);
    expect(idsOf(rows)).toEqual(aIds());
  });

  it('adds the company to an inner join, so a value both companies have doesn’t lead to B', async () => {
    const other = alias(invitations, 'other');
    const rows = await scopeA
      .select({ id: invitations.id, otherId: other.id })
      .from(invitations)
      .innerJoin(other, eq(other.email, invitations.email));
    expect(rows).toEqual([{ id: ids.invitedInA, otherId: ids.invitedInA }]); // A's row with itself
  });

  it('adds the company to a left join, so B’s rows come back as nothing', async () => {
    const other = alias(invitations, 'other');
    const rows = await scopeA
      .select({ id: invitations.id, otherId: other.id })
      .from(invitations)
      .leftJoin(other, and(eq(other.email, invitations.email), ne(other.id, invitations.id)));
    expect(rows).toEqual([{ id: ids.invitedInA, otherId: null }]);
  });

  it('adds the company to a join given as a function', async () => {
    const other = alias(memberships, 'other');
    const rows = await scopeA
      .select({ otherId: other.id })
      .from(memberships)
      .innerJoin(other, (fields) => eq(fields.otherId, fields.otherId));
    expect(rows.map((row) => row.otherId)).not.toContain(ids.ownerInB);
    expect(rows.map((row) => row.otherId)).not.toContain(ids.managerInB);
  });

  it('counts only its own rows', async () => {
    expect(await scopeA.count(memberships)).toBe(2);
    expect(await scopeA.count(memberships, eq(memberships.role, 'manager'))).toBe(0);
    expect(await scopeA.count(memberships, eq(memberships.companyId, ids.companyB))).toBe(0);
    expect(await scopeA.count(memberships, sql`1 = 1`)).toBe(2);
  });
});

describe('queries the scope refuses', () => {
  it('reading a table without company_id', () => {
    expect(() => scopeA.select().from(users)).toThrow(TenantScopeError);
    expect(() => scopeA.select().from(companies)).toThrow(TenantScopeError);
  });

  it('reading from raw SQL or a subquery', () => {
    expect(() => scopeA.select().from(sql`memberships` as never)).toThrow(TenantScopeError);
    const subquery = scopeA.select().from(memberships).as('sub');
    expect(() => scopeA.select().from(subquery as never)).toThrow(TenantScopeError);
  });

  it('joining a table without company_id', () => {
    expect(() =>
      scopeA.select().from(memberships).innerJoin(users, eq(users.id, memberships.userId)),
    ).toThrow(TenantScopeError);
    expect(() =>
      scopeA.select().from(memberships).leftJoin(users, eq(users.id, memberships.userId)),
    ).toThrow(TenantScopeError);
  });

  it.each(['rightJoin', 'crossJoin', 'innerJoinLateral', 'leftJoinLateral', 'crossJoinLateral'])(
    '%s',
    (method) => {
      const query = scopeA.select().from(memberships) as unknown as Record<
        string,
        (...args: unknown[]) => unknown
      >;
      const join = query[method];
      expect(join).toBeTypeOf('function');
      expect(() => join?.(alias(memberships, 'other'), sql`true`)).toThrow(TenantScopeError);
    },
  );

  // Drizzle's QueryBuilder can build a query with no company in it, and a set operator would run it
  // through the scope's connection: `union` would then return every company's rows.
  it.each(['union', 'unionAll', 'intersect', 'intersectAll', 'except', 'exceptAll'])(
    '%s',
    (method) => {
      const query = scopeA.select().from(memberships) as unknown as Record<
        string,
        (...args: unknown[]) => unknown
      >;
      const unscoped = new QueryBuilder().select().from(memberships);
      expect(query[method]).toBeTypeOf('function');
      expect(() => query[method]?.(unscoped)).toThrow(TenantScopeError);
    },
  );

  it('counting a table without company_id', () => {
    expect(() => scopeA.count(users as never)).toThrow(TenantScopeError);
  });

  it('writing to a table without company_id', () => {
    expect(() => scopeA.insert(users as never)).toThrow(TenantScopeError);
    expect(() => scopeA.update(users as never)).toThrow(TenantScopeError);
    expect(() => scopeA.delete(users as never)).toThrow(TenantScopeError);
  });
});

describe('inserting', () => {
  it('sets the company on a new row', async () => {
    const person = await addUser('New Person');
    const id = randomUUID();
    await scopeA
      .insert(memberships)
      .values({ id, userId: person, role: 'employee', createdAt: now });
    const [row] = await handle.db.select().from(memberships).where(eq(memberships.id, id));
    expect(row?.companyId).toBe(ids.companyA);
  });

  it('sets the company on every row of a batch', async () => {
    const people = [await addUser('First New'), await addUser('Second New')];
    await scopeA.insert(memberships).values(
      people.map((userId) => ({
        id: randomUUID(),
        userId,
        role: 'employee' as const,
        createdAt: now,
      })),
    );
    expect(await handle.db.$count(memberships, eq(memberships.companyId, ids.companyA))).toBe(4);
    expect(await handle.db.$count(memberships, eq(memberships.companyId, ids.companyB))).toBe(2);
  });

  it('can’t give an account a second company: the database refuses it (T23a)', async () => {
    const error: unknown = await scopeA
      .insert(memberships)
      .values({ id: randomUUID(), userId: ids.ownerB, role: 'employee', createdAt: now })
      .then(() => undefined)
      .catch((caught: unknown) => caught);
    expect(isDuplicateKey(error)).toBe(true);
    expect(await handle.db.$count(memberships, eq(memberships.userId, ids.ownerB))).toBe(1);
    expect(await scopeA.count(memberships)).toBe(2);
  });

  it('refuses a row that names a company, even its own', async () => {
    const person = await addUser('Sneaky Person');
    for (const companyId of [ids.companyB, ids.companyA]) {
      expect(() =>
        scopeA.insert(memberships).values({
          id: randomUUID(),
          userId: person,
          role: 'owner',
          createdAt: now,
          companyId,
        } as never),
      ).toThrow(TenantScopeError);
    }
    expect(await handle.db.$count(memberships, eq(memberships.userId, person))).toBe(0);
  });

  it('refuses upserts, which could update another company’s row by its key', async () => {
    const query = scopeA
      .insert(memberships)
      .values({ id: ids.ownerInB, userId: ids.ownerA, role: 'employee', createdAt: now });
    expect(() => query.onDuplicateKeyUpdate({ set: { role: 'employee' } })).toThrow(
      TenantScopeError,
    );
    expect(await rowsOfB()).toHaveLength(2);
  });

  it('refuses insert … select', () => {
    const builder = scopeA.insert(memberships) as unknown as {
      select: (query: unknown) => unknown;
    };
    expect(() => builder.select(scopeA.select().from(memberships))).toThrow(TenantScopeError);
  });
});

describe('updating', () => {
  it('changes nothing for an ID from the other company', async () => {
    const before = await rowsOfB();
    const [result] = await scopeA
      .update(memberships)
      .set({ role: 'employee' })
      .where(eq(memberships.id, ids.ownerInB));
    expect(result.affectedRows).toBe(0);
    expect(await rowsOfB()).toEqual(before);
  });

  it('changes nothing when filtering on the other company', async () => {
    const before = await rowsOfB();
    const [result] = await scopeA
      .update(memberships)
      .set({ status: 'disabled' })
      .where(eq(memberships.companyId, ids.companyB));
    expect(result.affectedRows).toBe(0);
    expect(await rowsOfB()).toEqual(before);
  });

  it('touches only its own rows when there is no .where()', async () => {
    const before = await rowsOfB();
    const [result] = await scopeA.update(memberships).set({ status: 'disabled' });
    expect(result.affectedRows).toBe(2);
    expect(await rowsOfB()).toEqual(before);
  });

  it('keeps the company when a later .where() replaces an earlier one', async () => {
    const before = await rowsOfB();
    await scopeA
      .update(memberships)
      .set({ status: 'disabled' })
      .$dynamic()
      .where(eq(memberships.id, ids.ownerInA))
      .where(sql`1 = 1`);
    expect(await rowsOfB()).toEqual(before);
  });

  it('refuses to move a row to another company', async () => {
    const before = await rowsOfB();
    expect(() => scopeA.update(memberships).set({ companyId: ids.companyB } as never)).toThrow(
      TenantScopeError,
    );
    expect(await rowsOfB()).toEqual(before);
    expect(await scopeA.count(memberships)).toBe(2);
  });
});

describe('deleting', () => {
  it('deletes nothing for an ID from the other company', async () => {
    const [result] = await scopeA.delete(memberships).where(eq(memberships.id, ids.ownerInB));
    expect(result.affectedRows).toBe(0);
    expect(await rowsOfB()).toHaveLength(2);
  });

  it('deletes nothing when filtering on the other company', async () => {
    const [result] = await scopeA
      .delete(memberships)
      .where(eq(memberships.companyId, ids.companyB));
    expect(result.affectedRows).toBe(0);
    expect(await rowsOfB()).toHaveLength(2);
  });

  it('deletes only its own rows when there is no .where()', async () => {
    const [result] = await scopeA.delete(memberships);
    expect(result.affectedRows).toBe(2);
    expect(await rowsOfB()).toHaveLength(2);
  });

  it('keeps the company when a later .where() replaces an earlier one', async () => {
    await scopeA
      .delete(memberships)
      .$dynamic()
      .where(eq(memberships.id, ids.ownerInA))
      .where(sql`1 = 1`);
    expect(await rowsOfB()).toHaveLength(2);
    expect(await scopeA.count(memberships)).toBe(0);
  });
});

describe('transactions', () => {
  it('give a scope for the same company', async () => {
    const seen = await scopeA.transaction(async (tx) => {
      expect(tx.companyId).toBe(ids.companyA);
      await tx.update(memberships).set({ status: 'disabled' });
      return idsOf(await tx.select().from(memberships).where(eq(memberships.status, 'disabled')));
    });
    expect(seen).toEqual(aIds());
    expect((await rowsOfB()).map((row) => row.status)).toEqual(['active', 'active']);
  });

  it('roll back everything when they fail', async () => {
    await expect(
      scopeA.transaction(async (tx) => {
        await tx.delete(memberships);
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await scopeA.count(memberships)).toBe(2);
  });

  it('refuse the same things', async () => {
    await scopeA.transaction((tx) => {
      expect(() => tx.select().from(users)).toThrow(TenantScopeError);
      expect(() => tx.insert(users as never)).toThrow(TenantScopeError);
      return Promise.resolve();
    });
  });
});

describe('forCompany', () => {
  it('refuses a missing company ID', () => {
    expect(() => forCompany(handle.db, '')).toThrow(TenantScopeError);
  });
});
