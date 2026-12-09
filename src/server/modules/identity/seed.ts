// Demo companies for `pnpm db:seed` and the tenancy tests (T18a, SPEC-identity §4).
// Every name and address is made up (app.md §2), and every email is under `.example`, a domain
// reserved for examples (RFC 6761), so no email can ever reach a real person.
// One person works for both companies, so tenant isolation is tested by company, not by person.
// Nobody gets a password here: signing in comes with T19.
import { randomUUID } from 'node:crypto';
import { eq, or } from 'drizzle-orm';
import { workspaceSkeleton } from '../../../shared/identity/workspace-address.ts';
import type { Database } from '../../db/client.ts';
import { companies, memberships, users, type Role } from '../../db/schema/index.ts';
import { forCompany } from './scope.ts';

interface DemoPerson {
  name: string;
  email: string;
  role: Role;
}

interface DemoCompany {
  slug: string;
  name: string;
  country: 'SE' | 'DE';
  people: DemoPerson[];
}

/** A bookkeeper who keeps the books for both companies. */
const sharedBookkeeper = {
  name: 'Elin Sandberg',
  email: 'elin.sandberg@sandberg-redovisning.example',
};

export const demoCompanies: readonly DemoCompany[] = [
  {
    slug: 'nordvik-lund',
    name: 'Nordvik & Lund AB',
    country: 'SE',
    people: [
      { name: 'Astrid Lindqvist', email: 'astrid.lindqvist@nordvik-lund.example', role: 'owner' },
      { name: 'Johan Ek', email: 'johan.ek@nordvik-lund.example', role: 'manager' },
      { name: 'Layla Haddad', email: 'layla.haddad@nordvik-lund.example', role: 'employee' },
      { ...sharedBookkeeper, role: 'employee' },
    ],
  },
  {
    slug: 'bergmann-haustechnik',
    name: 'Bergmann Haustechnik GmbH',
    country: 'DE',
    people: [
      {
        name: 'Katrin Bergmann',
        email: 'katrin.bergmann@bergmann-haustechnik.example',
        role: 'owner',
      },
      { name: 'Lukas Weber', email: 'lukas.weber@bergmann-haustechnik.example', role: 'manager' },
      {
        name: 'Mehmet Yılmaz',
        email: 'mehmet.yilmaz@bergmann-haustechnik.example',
        role: 'employee',
      },
      { ...sharedBookkeeper, role: 'employee' },
    ],
  },
];

export interface SeedResult {
  /** Workspace addresses created now. */
  created: string[];
  /** Workspace addresses left alone because they, or a look-alike, already exist. */
  skipped: string[];
}

/** The person's user ID: their existing account, or a new one. */
async function userFor(
  tx: Pick<Database, 'select' | 'insert'>,
  person: DemoPerson,
  now: Date,
): Promise<string> {
  const [existing] = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, person.email));
  if (existing) return existing.id;
  const id = randomUUID();
  await tx.insert(users).values({
    id,
    name: person.name,
    email: person.email,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

/**
 * Creates the demo companies, their people and memberships. Safe to run again: a company whose
 * workspace address (or a look-alike of it) already exists is left as it is.
 */
export async function seedDemoCompanies(db: Database, now = new Date()): Promise<SeedResult> {
  const result: SeedResult = { created: [], skipped: [] };
  for (const demo of demoCompanies) {
    const skeleton = workspaceSkeleton(demo.slug);
    const created = await db.transaction(async (tx) => {
      const taken = await tx.$count(
        companies,
        or(eq(companies.slug, demo.slug), eq(companies.slugSkeleton, skeleton)),
      );
      if (taken > 0) return false;

      const companyId = randomUUID();
      await tx.insert(companies).values({
        id: companyId,
        slug: demo.slug,
        slugSkeleton: skeleton,
        name: demo.name,
        country: demo.country,
        createdAt: now,
      });
      const scope = forCompany(tx, companyId);
      for (const person of demo.people) {
        const userId = await userFor(tx, person, now);
        await scope
          .insert(memberships)
          .values({ id: randomUUID(), userId, role: person.role, createdAt: now });
      }
      return true;
    });
    (created ? result.created : result.skipped).push(demo.slug);
  }
  return result;
}
