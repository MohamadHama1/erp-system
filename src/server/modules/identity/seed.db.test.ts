// The demo companies (T18a, SPEC-identity §4): one Swedish and one German, with fictional people
// only (app.md §2), each in one company only (an account belongs to one company, T23a).
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testAppLogin, testMigrateLogin, truncateAllTables } from '../../../../tests/setup/db.ts';
import {
  checkWorkspaceAddress,
  workspaceSkeleton,
} from '../../../shared/identity/workspace-address.ts';
import { createDatabase, type DatabaseHandle } from '../../db/client.ts';
import { companies, memberships, users } from '../../db/schema/index.ts';
import { demoCompanies, seedDemoCompanies } from './seed.ts';

const now = new Date('2026-12-09T09:00:00.000Z');
let handle: DatabaseHandle;

beforeAll(() => {
  handle = createDatabase(testAppLogin());
});

beforeEach(async () => {
  await truncateAllTables(testMigrateLogin());
});

afterAll(async () => {
  await truncateAllTables(testMigrateLogin());
  await handle.close();
});

describe('the demo data itself', () => {
  it('has one Swedish and one German company with valid, distinct workspace addresses', () => {
    expect(demoCompanies.map((company) => company.country).sort()).toEqual(['DE', 'SE']);
    for (const company of demoCompanies) {
      expect(checkWorkspaceAddress(company.slug)).toEqual({ ok: true });
    }
    const skeletons = demoCompanies.map((company) => workspaceSkeleton(company.slug));
    expect(new Set(skeletons).size).toBe(skeletons.length);
  });

  it('gives each company exactly one Owner', () => {
    for (const company of demoCompanies) {
      expect(company.people.filter((person) => person.role === 'owner')).toHaveLength(1);
    }
  });

  it('uses only addresses under the reserved .example domain, so no email can reach a real person', () => {
    const emails = demoCompanies.flatMap((company) => company.people.map((person) => person.email));
    expect(emails.length).toBeGreaterThan(0);
    for (const email of emails) {
      expect(email).toMatch(/^[a-z.]+@[a-z-]+\.example$/);
    }
  });

  it('puts every person in one company only (T23a)', () => {
    const emails = demoCompanies.flatMap((company) => company.people.map((person) => person.email));
    expect(new Set(emails).size).toBe(emails.length);
  });
});

describe('seedDemoCompanies', () => {
  it('creates both companies, their people and memberships', async () => {
    const result = await seedDemoCompanies(handle.db, now);

    expect(result.created.sort()).toEqual(demoCompanies.map((company) => company.slug).sort());
    expect(result.skipped).toEqual([]);

    for (const demo of demoCompanies) {
      const [company] = await handle.db
        .select()
        .from(companies)
        .where(eq(companies.slug, demo.slug));
      expect(company).toMatchObject({
        name: demo.name,
        country: demo.country,
        slugSkeleton: workspaceSkeleton(demo.slug),
      });
      const rows = await handle.db
        .select({ email: users.email, role: memberships.role, status: memberships.status })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(eq(memberships.companyId, company?.id ?? ''));
      expect(rows.sort((a, b) => a.email.localeCompare(b.email))).toEqual(
        demo.people
          .map((person) => ({ email: person.email, role: person.role, status: 'active' }))
          .sort((a, b) => a.email.localeCompare(b.email)),
      );
    }
  });

  it('gives each person one account and one membership', async () => {
    await seedDemoCompanies(handle.db, now);
    const people = demoCompanies.flatMap((company) => company.people).length;
    expect(await handle.db.$count(users)).toBe(people);
    expect(await handle.db.$count(memberships)).toBe(people);
  });

  it('stops at a company whose person already has an account, and keeps nothing of it (T23a)', async () => {
    const [first, second] = demoCompanies;
    if (!first || !second) throw new Error('expected two demo companies');
    const taken = second.people.at(-1)!;
    await handle.db.insert(users).values({
      id: randomUUID(),
      name: taken.name,
      email: taken.email,
      createdAt: now,
      updatedAt: now,
    });
    await expect(seedDemoCompanies(handle.db, now)).rejects.toThrow();
    expect(await handle.db.$count(companies, eq(companies.slug, second.slug))).toBe(0);
    expect(await handle.db.$count(companies, eq(companies.slug, first.slug))).toBe(1);
    expect(await handle.db.$count(users)).toBe(first.people.length + 1);
  });

  it('uses random IDs', async () => {
    await seedDemoCompanies(handle.db, now);
    const ids = [
      ...(await handle.db.select({ id: companies.id }).from(companies)),
      ...(await handle.db.select({ id: users.id }).from(users)),
      ...(await handle.db.select({ id: memberships.id }).from(memberships)),
    ].map((row) => row.id);
    for (const id of ids)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('can run again without changing anything', async () => {
    await seedDemoCompanies(handle.db, now);
    const count = async () => ({
      companies: await handle.db.$count(companies),
      users: await handle.db.$count(users),
      memberships: await handle.db.$count(memberships),
    });
    const before = await count();

    const again = await seedDemoCompanies(handle.db, now);

    expect(again.created).toEqual([]);
    expect(again.skipped.sort()).toEqual(demoCompanies.map((company) => company.slug).sort());
    expect(await count()).toEqual(before);
  });

  it('leaves alone a workspace someone already took, or a look-alike of it, and seeds the rest', async () => {
    const [first, second] = demoCompanies;
    if (!first || !second) throw new Error('expected two demo companies');
    // A look-alike: same skeleton, different address (e.g. "nordvik-lund" and "nordviklund").
    const lookAlike = first.slug.replaceAll('-', '');
    await handle.db.insert(companies).values({
      id: randomUUID(),
      slug: lookAlike,
      slugSkeleton: workspaceSkeleton(lookAlike),
      name: 'Someone else',
      country: 'SE',
      createdAt: now,
    });

    const result = await seedDemoCompanies(handle.db, now);

    expect(result).toEqual({ created: [second.slug], skipped: [first.slug] });
    expect(await handle.db.$count(companies, eq(companies.slug, first.slug))).toBe(0);
  });
});
