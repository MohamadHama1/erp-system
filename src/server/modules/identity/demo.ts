// Demo companies (SPEC-website §9, T24d): a company of one's own for whoever tries the demo, with
// the seed's fictional people. Creating one and finding the ones to delete are identity's part,
// because companies and accounts are; `src/server/modules/demo` fills them and deletes them.
//
// - Nobody in a demo company has a password, and their addresses are under `.invalid`, which can
//   never receive email (RFC 6761). So the session a demo starts with is the only way in.
// - At most 50 exist at once. The company is added first and counted after, so two people starting
//   at the same moment, in one process or in two, can't both take the last place.
import { randomInt, randomUUID } from 'node:crypto';
import { and, eq, lte } from 'drizzle-orm';
import { demoLifetimeMs } from '../../../shared/identity/demo.ts';
import { demoAddress, workspaceSkeleton } from '../../../shared/identity/workspace-address.ts';
import type { Database } from '../../db/client.ts';
import { companies } from '../../db/schema/index.ts';
import type { CountryCode } from './company-record.ts';
import type { Contact } from './members.ts';
import { forCompany, type CompanyScope } from './scope.ts';
import { addDemoPeople, demoCompanies } from './seed.ts';

/** RATE-1: how many demo companies may exist at once. */
export const demosAtOnce = 50;

/** The domain of every address in a demo company. No email is ever sent to it (delivery.ts). */
export const demoEmailDomain = 'demo.invalid';

/** A demo company just made: its people are there, and the rest is still to be filled in. */
export interface OpenedDemo {
  readonly companyId: string;
  readonly ownerId: string;
  /** Who the visitor is there, with the address nobody can receive. */
  readonly owner: Contact;
  readonly workspace: string;
  readonly name: string;
  readonly country: CountryCode;
  readonly scope: CompanyScope;
  /** The seed company it's a copy of, which its records are listed under. */
  readonly template: string;
  /** Its people by user ID, with the addresses the seed knows them by. */
  readonly contacts: (userIds: readonly string[]) => Promise<Map<string, Contact>>;
}

export interface Demos {
  /** Makes a copy of the country's demo company. Undefined when there are already 50. */
  open(country: CountryCode, now: Date): Promise<OpenedDemo | undefined>;
  /** The demo companies whose two hours are over, the oldest first. */
  ended(now: Date): Promise<string[]>;
}

/** Ten random characters that can't be mistaken for one another. */
export function demoCode(): string {
  const { alphabet, length } = demoAddress;
  return Array.from({ length }, () => alphabet[randomInt(alphabet.length)]).join('');
}

/** `astrid.lindqvist@nordvik-lund.example` as she is in this one demo company. */
export const demoEmail = (email: string, code: string): string =>
  `${email.slice(0, email.indexOf('@'))}.${code}@${demoEmailDomain}`;

export function createDemos(db: Database): Demos {
  return {
    async open(country, now) {
      const demo = demoCompanies.find((company) => company.country === country);
      if (demo === undefined) throw new Error(`no demo company for ${country}`);
      const code = demoCode();
      const companyId = randomUUID();
      const workspace = `${demoAddress.prefix}${code}`;
      await db.insert(companies).values({
        id: companyId,
        slug: workspace,
        slugSkeleton: workspaceSkeleton(workspace),
        name: demo.name,
        country,
        isDemo: true,
        createdAt: now,
      });
      if ((await db.$count(companies, eq(companies.isDemo, true))) > demosAtOnce) {
        await db.delete(companies).where(eq(companies.id, companyId));
        return undefined;
      }
      const people = demo.people.map((person) => ({
        ...person,
        email: demoEmail(person.email, code),
      }));
      const ids = await db.transaction((tx) => addDemoPeople(tx, companyId, people, now));
      const contacts = new Map(
        demo.people.flatMap(({ name, email }, i) => {
          const id = ids[i];
          return id === undefined ? [] : [[id, { name, email }] as const];
        }),
      );
      const owner = people.findIndex((person) => person.role === 'owner');
      const [ownerId, ownerIs] = [ids[owner], people[owner]];
      if (ownerId === undefined || ownerIs === undefined) {
        throw new Error(`the demo company for ${country} has no Owner`);
      }
      return {
        companyId,
        ownerId,
        owner: { name: ownerIs.name, email: ownerIs.email },
        workspace,
        name: demo.name,
        country,
        scope: forCompany(db, companyId),
        template: demo.slug,
        contacts: (userIds) =>
          Promise.resolve(new Map([...contacts].filter(([id]) => userIds.includes(id)))),
      };
    },

    async ended(now) {
      const rows = await db
        .select({ id: companies.id })
        .from(companies)
        .where(
          and(
            eq(companies.isDemo, true),
            lte(companies.createdAt, new Date(now.getTime() - demoLifetimeMs)),
          ),
        )
        .orderBy(companies.createdAt);
      return rows.map((row) => row.id);
    },
  };
}
