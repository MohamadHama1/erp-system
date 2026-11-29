// drizzle-kit (dev only): `pnpm db:generate` turns schema changes into SQL files in migrations/.
// It never connects to a database. Migrations are applied by scripts/db-migrate.ts as the
// migration user (DB-1).
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'mysql',
  schema: './src/server/db/schema/index.ts',
  out: './migrations',
  strict: true,
  verbose: true,
});
