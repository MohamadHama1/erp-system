// `pnpm db:seed`: fills the app database with fictional demo data, never real people (app.md §2).
// Each module adds its seeder to the list below as it's built (plan.md: seed data grows with the app).
// Runs as the app user, which can only read and write data. Refuses to run in production.
import { ConfigError, loadConfig } from '../src/server/config/env.ts';
import { createDatabase, type Database } from '../src/server/db/client.ts';

interface Seeder {
  name: string;
  run(db: Database): Promise<void>;
}

const seeders: Seeder[] = [];

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  if (config.nodeEnv === 'production') {
    throw new Error('db:seed refuses to run in production.');
  }
  if (!config.database) throw new ConfigError(['missing DB_NAME']);

  if (seeders.length === 0) {
    console.log('Nothing to seed yet: modules add their demo data as they are built.');
    return;
  }
  const handle = createDatabase(config.database);
  try {
    for (const seeder of seeders) {
      await seeder.run(handle.db);
      console.log(`Seeded ${seeder.name}.`);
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
