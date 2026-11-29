// Playwright global teardown: empty the test database the e2e server wrote to.
import { testMigrateLogin, truncateAllTables } from '../tests/setup/db.ts';

export default async function teardown(): Promise<void> {
  await truncateAllTables(testMigrateLogin());
}
