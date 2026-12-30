// `pnpm db:seed`: fills the app database with fictional demo data, never real people (app.md §2).
// The two demo companies come from identity's seed, and what's in them from every module's own
// (src/server/modules/demo/fill.ts, which a visitor's demo company is filled with too).
// Runs as the app user, which can only read and write data. Refuses to run in production.
// Safe to run again: whatever is already there is left as it is.
import { eq } from 'drizzle-orm';
import { ConfigError, loadConfig, type AppConfig } from '../src/server/config/env.ts';
import { createDatabase, type Database } from '../src/server/db/client.ts';
import { companies } from '../src/server/db/schema/index.ts';
import { fillDemoCompany } from '../src/server/modules/demo/fill.ts';
import { createReceipts } from '../src/server/modules/finance/receipts.ts';
import { companyTransaction } from '../src/server/modules/identity/company-record.ts';
import { contactsInCompany } from '../src/server/modules/identity/members.ts';
import { forCompany } from '../src/server/modules/identity/scope.ts';
import { demoCompanies, seedDemoCompanies } from '../src/server/modules/identity/seed.ts';
import { createFieldCipher } from '../src/server/security/field-crypto.ts';

async function seed(db: Database, config: AppConfig): Promise<void> {
  const { created, skipped } = await seedDemoCompanies(db);
  if (created.length > 0) console.log(`Created ${created.join(', ')}.`);
  if (skipped.length > 0) console.log(`Already there: ${skipped.join(', ')}.`);

  const cipher = createFieldCipher(config.dataKey);
  const sources = {
    cipher,
    transaction: companyTransaction(db),
    receipts: createReceipts({ cipher, storageDir: config.storageDir }),
  };
  for (const { slug } of demoCompanies) {
    const [company] = await db
      .select({ id: companies.id, name: companies.name, country: companies.country })
      .from(companies)
      .where(eq(companies.slug, slug));
    if (company === undefined) continue;
    const { id, name, country } = company;
    const scope = forCompany(db, id);
    const contacts = (ids: readonly string[]) => contactsInCompany(scope, db, ids);
    const added = await fillDemoCompany(sources, {
      scope,
      name,
      country,
      template: slug,
      contacts,
    });
    const parts = Object.entries(added).filter(([, count]) => count > 0);
    console.log(
      parts.length === 0
        ? `${slug} already had its records.`
        : `Added to ${slug}: ${parts.map(([what, count]) => `${what} (${count})`).join(', ')}.`,
    );
  }
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  if (config.nodeEnv === 'production') {
    throw new Error('db:seed refuses to run in production.');
  }
  if (!config.database) throw new ConfigError(['missing DB_NAME']);

  const handle = createDatabase(config.database);
  try {
    await seed(handle.db, config);
  } finally {
    await handle.close();
  }
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) console.error(`db:seed not run. ${error.message}`);
  else console.error('db:seed failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
