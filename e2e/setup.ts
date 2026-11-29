// Playwright global setup: bring the test database up to the latest migrations, so the e2e server
// finds every table even when the database tests haven't run first.
import { runMigrations } from '../src/server/db/migrations.ts';
import { testMigrateLogin } from '../tests/setup/db.ts';

export default async function setup(): Promise<void> {
  await runMigrations(testMigrateLogin());
}
