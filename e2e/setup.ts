// Playwright global setup: bring the test database up to the latest migrations, so the e2e server
// finds every table even when the database tests haven't run first, then add the demo companies
// with a test password, so tests can sign in (e2e/accounts.ts).
import { runMigrations } from '../src/server/db/migrations.ts';
import { testMigrateLogin, truncateAllTables } from '../tests/setup/db.ts';
import { seedAccounts } from './accounts.ts';

export default async function setup(): Promise<void> {
  await runMigrations(testMigrateLogin());
  await truncateAllTables(testMigrateLogin()); // whatever an interrupted run left behind
  await seedAccounts();
}
