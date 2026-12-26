// Playwright global setup: empty the test database, then add the demo companies with a test password,
// so tests can sign in (e2e/accounts.ts). Its tables are there by now: the e2e server's command runs
// the migrations before it starts (playwright.config.ts).
import { testMigrateLogin, truncateAllTables } from '../tests/setup/db.ts';
import { seedAccounts } from './accounts.ts';

export default async function setup(): Promise<void> {
  await truncateAllTables(testMigrateLogin()); // whatever an interrupted run left behind
  await seedAccounts();
}
