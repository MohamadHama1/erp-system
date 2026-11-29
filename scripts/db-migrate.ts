// `pnpm db:migrate`: applies migrations/ as the migration user (SPEC-platform §6, DB-1).
// `pnpm db:migrate --test` does the same for the test database.
import { ConfigError } from '../src/server/config/env.ts';
import { migrationLogin, runMigrations } from '../src/server/db/migrations.ts';

async function main(): Promise<void> {
  const target = process.argv.includes('--test') ? 'test' : 'app';
  const login = migrationLogin(process.env, target);
  await runMigrations(login);
  console.log(`Migrations applied to ${login.name}.`);
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) console.error(`db:migrate not run. ${error.message}`);
  else console.error('db:migrate failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
