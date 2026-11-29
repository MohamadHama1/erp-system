// Vitest global setup for the `db` project: rebuild the test database from the migrations before
// the run, and empty every table after it, so a test run leaves no data behind.
import { runMigrations } from '../../src/server/db/migrations.ts';
import { dropAllTables, testMigrateLogin, truncateAllTables } from './db.ts';

export default async function setup(): Promise<() => Promise<void>> {
  const login = testMigrateLogin();
  await dropAllTables(login);
  await runMigrations(login);
  return async () => {
    await truncateAllTables(login);
  };
}
