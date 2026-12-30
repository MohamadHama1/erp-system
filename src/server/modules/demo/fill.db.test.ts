// A visitor's demo company (SPEC-website §9.3): the seed's people and records, in a copy of its own.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testAppLogin, testMigrateLogin, truncateAllTables } from '../../../../tests/setup/db.ts';
import { demoLifetimeMs } from '../../../shared/identity/demo.ts';
import { isDemoWorkspace } from '../../../shared/identity/workspace-address.ts';
import { loadConfig } from '../../config/env.ts';
import { createDatabase, type DatabaseHandle } from '../../db/client.ts';
import { accounts, companies, invoices, memberships, users } from '../../db/schema/index.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { createReceipts } from '../finance/receipts.ts';
import { companyTransaction } from '../identity/company-record.ts';
import { createDemos, demosAtOnce, type OpenedDemo } from '../identity/demo.ts';
import { contactsInCompany } from '../identity/members.ts';
import { forCompany } from '../identity/scope.ts';
import { demoCompanies, seedDemoCompanies } from '../identity/seed.ts';
import { fillDemoCompany } from './fill.ts';

const config = loadConfig({ NODE_ENV: 'test' });
const now = new Date('2026-12-30T09:00:00.000Z');
const cipher = createFieldCipher(config.dataKey);
let handle: DatabaseHandle;
let storageDir: string;

beforeAll(async () => {
  handle = createDatabase(testAppLogin());
  storageDir = await mkdtemp(join(tmpdir(), 'erp-demo-'));
});
beforeEach(async () => {
  await truncateAllTables(testMigrateLogin());
});
afterAll(async () => {
  await truncateAllTables(testMigrateLogin());
  await handle.close();
  await rm(storageDir, { recursive: true, force: true });
});

const sources = () => ({
  cipher,
  transaction: companyTransaction(handle.db),
  receipts: createReceipts({ cipher, storageDir }),
});

async function open(country: 'SE' | 'DE', at = now): Promise<OpenedDemo> {
  const demo = await createDemos(handle.db).open(country, at);
  if (demo === undefined) throw new Error('no room for a demo');
  return demo;
}

describe('a demo company', () => {
  it.each(['SE', 'DE'] as const)(
    'has everything the seed’s company for %s has',
    { timeout: 60_000 },
    async (country) => {
      const template = demoCompanies.find((company) => company.country === country);
      if (template === undefined) throw new Error('no template');
      await seedDemoCompanies(handle.db, now);
      const [seeded] = await handle.db
        .select()
        .from(companies)
        .where(eq(companies.slug, template.slug));
      if (seeded === undefined) throw new Error('not seeded');
      const scope = forCompany(handle.db, seeded.id);
      const expected = await fillDemoCompany(
        sources(),
        {
          scope,
          name: seeded.name,
          country,
          template: template.slug,
          contacts: (ids) => contactsInCompany(scope, handle.db, ids),
        },
        now,
      );

      const demo = await open(country);
      expect(await fillDemoCompany(sources(), demo, now)).toEqual(expected);
      expect(Object.values(expected).every((count) => count > 0)).toBe(true);
    },
  );

  it('is marked, and has an address only a demo company can have', async () => {
    const demo = await open('SE');
    const [row] = await handle.db.select().from(companies);
    expect(row).toMatchObject({
      id: demo.companyId,
      slug: demo.workspace,
      name: 'Nordvik & Lund AB',
      country: 'SE',
      isDemo: true,
      createdAt: now,
    });
    expect(isDemoWorkspace(demo.workspace)).toBe(true);
  });

  it('gives nobody a password or an address that can receive email', async () => {
    const demo = await open('DE');
    const people = await handle.db.select().from(users);
    expect(people).toHaveLength(4);
    for (const { email } of people) {
      expect(email).toMatch(/^[a-z.]+\.[a-z2-9]{10}@demo\.invalid$/);
    }
    expect(await handle.db.$count(accounts)).toBe(0);
    const [owner] = await demo.scope
      .select()
      .from(memberships)
      .where(eq(memberships.userId, demo.ownerId));
    expect(owner?.role).toBe('owner');
  });

  it('can exist many times over, each with its own people', async () => {
    const [first, second] = [await open('SE'), await open('SE')];
    expect(first.workspace).not.toBe(second.workspace);
    expect(first.ownerId).not.toBe(second.ownerId);
    expect(await handle.db.$count(users)).toBe(8);
  });

  it('dates its records around the day it’s started', { timeout: 60_000 }, async () => {
    const later = new Date('2027-05-12T09:00:00.000Z');
    const demo = await open('SE', later);
    await fillDemoCompany(sources(), demo, later);
    const days = (await demo.scope.select({ day: invoices.datedOn }).from(invoices))
      .map(({ day }) => day)
      .sort();
    expect(days.at(-1)?.slice(0, 7)).toMatch(/^2027-0[45]$/);
  });
});

describe('50 demo companies at once', () => {
  async function addDemos(count: number, createdAt = now): Promise<void> {
    await handle.db.insert(companies).values(
      Array.from({ length: count }, (_, i) => ({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        slug: `filler-${i}`,
        slugSkeleton: `filler${i}`,
        name: 'Filler',
        country: 'SE' as const,
        isDemo: true,
        createdAt,
      })),
    );
  }

  it('refuses the 51st, and leaves nothing of it behind', async () => {
    await addDemos(demosAtOnce - 1);
    const demos = createDemos(handle.db);
    expect(await demos.open('SE', now)).toBeDefined();
    expect(await demos.open('SE', now)).toBeUndefined();
    expect(await handle.db.$count(companies)).toBe(demosAtOnce);
    expect(await handle.db.$count(users)).toBe(4);
  });

  it('never lets more in when several start at the same moment', async () => {
    await addDemos(demosAtOnce - 2);
    const demos = createDemos(handle.db);
    await Promise.all(Array.from({ length: 6 }, () => demos.open('DE', now)));
    expect(await handle.db.$count(companies)).toBeLessThanOrEqual(demosAtOnce);
  });

  it('doesn’t count ordinary companies', async () => {
    await addDemos(demosAtOnce - 1);
    await seedDemoCompanies(handle.db, now);
    expect(await createDemos(handle.db).open('SE', now)).toBeDefined();
  });
});

describe('the demo companies whose time is over', () => {
  it('are the ones started two hours ago or earlier, and never an ordinary company', async () => {
    await seedDemoCompanies(handle.db, new Date(now.getTime() - 10 * demoLifetimeMs));
    const oldest = await open('SE', new Date(now.getTime() - 2 * demoLifetimeMs));
    const justOver = await open('DE', new Date(now.getTime() - demoLifetimeMs));
    await open('SE', new Date(now.getTime() - demoLifetimeMs + 1));
    expect(await createDemos(handle.db).ended(now)).toEqual([oldest.companyId, justOver.companyId]);
  });
});
