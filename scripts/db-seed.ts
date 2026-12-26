// `pnpm db:seed`: fills the app database with fictional demo data, never real people (app.md §2).
// Each module adds its seeder to the list below as it's built (plan.md: seed data grows with the app).
// Runs as the app user, which can only read and write data. Refuses to run in production.
import { eq } from 'drizzle-orm';
import { ConfigError, loadConfig, type AppConfig } from '../src/server/config/env.ts';
import { createDatabase, type Database } from '../src/server/db/client.ts';
import { companies } from '../src/server/db/schema/index.ts';
import {
  demoCustomers,
  seedDemoCustomers,
  seedDemoNotes,
} from '../src/server/modules/customers/seed.ts';
import { demoAppointments, seedDemoAppointments } from '../src/server/modules/calendar/seed.ts';
import { demoDetails, seedDemoDetails } from '../src/server/modules/company/seed.ts';
import { createReceipts } from '../src/server/modules/finance/receipts.ts';
import { demoExpenses, seedDemoExpenses } from '../src/server/modules/finance/seed.ts';
import { companyTransaction } from '../src/server/modules/identity/company-record.ts';
import { contactsInCompany } from '../src/server/modules/identity/members.ts';
import { forCompany } from '../src/server/modules/identity/scope.ts';
import { seedDemoCompanies } from '../src/server/modules/identity/seed.ts';
import { seedDemoInvoices } from '../src/server/modules/sales/seed-invoices.ts';
import { seedDemoQuotes } from '../src/server/modules/sales/seed.ts';
import {
  demoProfiles,
  seedDemoAdjustments,
  seedDemoLeave,
  seedDemoProfiles,
} from '../src/server/modules/staff/seed.ts';
import {
  demoProjects,
  seedDemoComments,
  seedDemoProjects,
  seedDemoTasks,
} from '../src/server/modules/tasks/seed.ts';
import { createFieldCipher } from '../src/server/security/field-crypto.ts';

interface Seeder {
  name: string;
  /** Returns a short summary of what it did. */
  run(db: Database, config: AppConfig): Promise<string>;
}

const seeders: Seeder[] = [
  {
    name: 'demo companies (identity, T18a)',
    async run(db) {
      const { created, skipped } = await seedDemoCompanies(db);
      const parts = [
        created.length > 0 ? `created ${created.join(', ')}` : '',
        skipped.length > 0 ? `already there: ${skipped.join(', ')}` : '',
      ];
      return parts.filter(Boolean).join('; ');
    },
  },
  {
    name: 'demo customers and their notes (customers, T32, T33)',
    async run(db, config) {
      const cipher = createFieldCipher(config.dataKey);
      const parts: string[] = [];
      for (const slug of Object.keys(demoCustomers)) {
        const [company] = await db
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.slug, slug));
        if (company === undefined) continue;
        const scope = forCompany(db, company.id);
        const created = await seedDemoCustomers(scope, cipher, slug);
        parts.push(created > 0 ? `${created} in ${slug}` : `${slug} already has customers`);
        const notes = await seedDemoNotes(scope, slug);
        parts.push(notes > 0 ? `${notes} notes there` : 'and has notes');
      }
      return parts.join('; ') || 'no demo company to give them to';
    },
  },
  {
    name: 'demo work details and leave (staff, T34 to T36)',
    async run(db, config) {
      const cipher = createFieldCipher(config.dataKey);
      const parts: string[] = [];
      for (const slug of Object.keys(demoProfiles)) {
        const [company] = await db
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.slug, slug));
        if (company === undefined) continue;
        const scope = forCompany(db, company.id);
        const contacts = (ids: readonly string[]) => contactsInCompany(scope, db, ids);
        const created = await seedDemoProfiles(scope, contacts, slug);
        parts.push(
          created > 0
            ? `${created} in ${slug}`
            : `none in ${slug}, which has some already or none of the demo people`,
        );
        const leave = await seedDemoLeave(scope, cipher, contacts, slug);
        parts.push(leave > 0 ? `${leave} times off there` : 'and no new leave');
        const adjusted = await seedDemoAdjustments(scope, contacts, slug);
        parts.push(adjusted > 0 ? `${adjusted} with saved days` : 'and no new saved days');
      }
      return parts.join('; ') || 'no demo company to give them to';
    },
  },
  {
    name: 'demo projects, tasks and comments (T38, T39, T41)',
    async run(db) {
      const parts: string[] = [];
      for (const slug of Object.keys(demoProjects)) {
        const [company] = await db
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.slug, slug));
        if (company === undefined) continue;
        const scope = forCompany(db, company.id);
        const contacts = (ids: readonly string[]) => contactsInCompany(scope, db, ids);
        const created = await seedDemoProjects(scope, contacts, slug);
        parts.push(created > 0 ? `${created} in ${slug}` : `${slug} already has projects`);
        const tasks = await seedDemoTasks(scope, contacts, slug);
        parts.push(tasks > 0 ? `${tasks} tasks there` : 'and no new tasks');
        const comments = await seedDemoComments(scope, contacts, slug);
        parts.push(comments > 0 ? `${comments} comments on them` : 'and no new comments');
      }
      return parts.join('; ') || 'no demo company to give them to';
    },
  },
  {
    name: 'demo appointments (calendar, T47)',
    async run(db) {
      const parts: string[] = [];
      for (const slug of Object.keys(demoAppointments)) {
        const [company] = await db
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.slug, slug));
        if (company === undefined) continue;
        const scope = forCompany(db, company.id);
        const contacts = (ids: readonly string[]) => contactsInCompany(scope, db, ids);
        const created = await seedDemoAppointments(scope, contacts, slug);
        parts.push(created > 0 ? `${created} in ${slug}` : `${slug} already has appointments`);
      }
      return parts.join('; ') || 'no demo company to give them to';
    },
  },
  {
    name: 'demo company details, quotes and invoices (company and sales, T42, T43)',
    async run(db, config) {
      const cipher = createFieldCipher(config.dataKey);
      const transaction = companyTransaction(db);
      const parts: string[] = [];
      for (const slug of Object.keys(demoDetails)) {
        const [company] = await db
          .select({ id: companies.id, name: companies.name, country: companies.country })
          .from(companies)
          .where(eq(companies.slug, slug));
        if (company === undefined) continue;
        const { id, ...seller } = company;
        const filled = await seedDemoDetails(id, transaction, cipher, slug);
        parts.push(filled ? `${slug}’s page filled in` : `${slug}’s page left as it is`);
        const scope = forCompany(db, id);
        const contacts = (ids: readonly string[]) => contactsInCompany(scope, db, ids);
        const sources = { cipher, transaction, contacts };
        const quotes = await seedDemoQuotes(scope, sources, seller, slug);
        parts.push(quotes > 0 ? `${quotes} quotes there` : 'and no new quotes');
        const invoices = await seedDemoInvoices(scope, sources, seller, slug);
        parts.push(invoices > 0 ? `${invoices} invoices there` : 'and no new invoices');
      }
      return parts.join('; ') || 'no demo company to give them to';
    },
  },
  {
    name: 'demo expenses with their receipts (finance, T50)',
    async run(db, config) {
      const cipher = createFieldCipher(config.dataKey);
      const receipts = createReceipts({ cipher, storageDir: config.storageDir });
      const parts: string[] = [];
      for (const slug of Object.keys(demoExpenses)) {
        const [company] = await db
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.slug, slug));
        if (company === undefined) continue;
        const scope = forCompany(db, company.id);
        const contacts = (ids: readonly string[]) => contactsInCompany(scope, db, ids);
        const created = await seedDemoExpenses(scope, { contacts, receipts }, slug);
        parts.push(created > 0 ? `${created} in ${slug}` : `${slug} already has expenses`);
      }
      return parts.join('; ') || 'no demo company to give them to';
    },
  },
];

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  if (config.nodeEnv === 'production') {
    throw new Error('db:seed refuses to run in production.');
  }
  if (!config.database) throw new ConfigError(['missing DB_NAME']);

  const handle = createDatabase(config.database);
  try {
    for (const seeder of seeders) {
      const summary = await seeder.run(handle.db, config);
      console.log(`Seeded ${seeder.name}: ${summary}.`);
    }
  } finally {
    await handle.close();
  }
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) console.error(`db:seed not run. ${error.message}`);
  else console.error('db:seed failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
