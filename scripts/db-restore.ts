// `pnpm db:restore <file>`: restores a nightly backup into the empty database DB_NAME names, as the
// migration user (SPEC-privacy §9, DB-4). `--test` restores into the test database instead, for
// the restore test on this machine. BACKUP_KEY must be the key the backup was made with.
// It prints counts only, never a value.
import { resolve } from 'node:path';
import { ConfigError } from '../src/server/config/env.ts';
import { migrationLogin } from '../src/server/db/migrations.ts';
import { backupKeyBytes } from '../src/server/jobs/backup-file.ts';
import { restoreBackup } from '../src/server/jobs/restore.ts';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const files = args.filter((arg) => !arg.startsWith('--'));
  if (files.length !== 1 || files[0] === undefined) {
    throw new Error('give one backup file: pnpm db:restore <file> [--test]');
  }
  const backupKey = process.env.BACKUP_KEY?.trim();
  if (!backupKey) throw new ConfigError(['missing BACKUP_KEY']);
  const login = migrationLogin(process.env, args.includes('--test') ? 'test' : 'app');
  const result = await restoreBackup({
    file: resolve(files[0]),
    key: backupKeyBytes(backupKey),
    login,
  });
  const tables = Object.keys(result.rows).length;
  const rows = Object.values(result.rows).reduce((sum, n) => sum + n, 0);
  console.log(
    `Restored the backup of ${result.createdAt} (schema ${result.schema}) into ${login.name}: ` +
      `${rows} rows in ${tables} tables. Everyone signs in again.`,
  );
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) console.error(`db:restore not run. ${error.message}`);
  else console.error('db:restore failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
