import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { mailpit } from './e2e/mailpit.ts';

const port = 3100;
const inCi = process.env.CI !== undefined;

// The e2e server uses the test database login from .env locally, or from the environment in CI.
if (existsSync('.env')) process.loadEnvFile('.env');
const testDatabase = {
  DB_HOST: process.env.DB_HOST ?? '127.0.0.1',
  DB_PORT: process.env.DB_PORT ?? '3306',
  DB_NAME: process.env.DB_TEST_NAME ?? '',
  DB_USER: process.env.DB_USER ?? '',
  DB_PASSWORD: process.env.DB_PASSWORD ?? '',
  // A fresh secret per run is fine: nothing signed outlives the run. It's kept in the environment
  // so the global setup, which encrypts the test 2FA keys with it, gets the same one.
  COOKIE_SECRET: (process.env.E2E_COOKIE_SECRET ??= randomBytes(32).toString('base64url')),
  // The field encryption key (DB-3): fresh per run too, since the run's data is deleted after it.
  DATA_KEY: (process.env.E2E_DATA_KEY ??= randomBytes(32).toString('base64')),
  // The daily job's secrets (T30), fresh per run as well. e2e/jobs.spec.ts calls the job with the
  // token, as hPanel's cron does.
  BACKUP_KEY: (process.env.E2E_BACKUP_KEY ??= randomBytes(32).toString('base64')),
  JOBS_TOKEN: (process.env.E2E_JOBS_TOKEN ??= randomBytes(32).toString('base64url')),
};

export default defineConfig({
  testDir: 'e2e',
  // The test database is emptied before and after: the e2e server writes rate-limit counters and
  // sign-ups to it, and no data is left behind.
  globalSetup: './e2e/setup.ts',
  globalTeardown: './e2e/teardown.ts',
  fullyParallel: true,
  forbidOnly: inCi,
  retries: inCi ? 1 : 0,
  reporter: inCi ? 'github' : 'list',
  use: { baseURL: `http://127.0.0.1:${port}` },
  projects: [
    {
      name: 'desktop',
      // Locally: the Microsoft Edge that ships with Windows, so no browser download. CI: Playwright's Chromium.
      use: { ...devices['Desktop Chrome'], ...(inCi ? {} : { channel: 'msedge' }) },
      testIgnore: /-performance\.spec\.ts/,
    },
    {
      // Timings, run apart with one worker (`pnpm test:performance`), so no other test shares the CPU.
      name: 'performance',
      use: { ...devices['Desktop Chrome'], ...(inCi ? {} : { channel: 'msedge' }) },
      testMatch: /-performance\.spec\.ts/,
      fullyParallel: false,
    },
  ],
  webServer: [
    {
      // Locally the Mailpit on PATH (T01). In CI, the container the workflow started, reused here.
      command: `mailpit --smtp 127.0.0.1:${mailpit.smtp} --listen 127.0.0.1:${mailpit.http}`,
      url: `http://127.0.0.1:${mailpit.http}/readyz`,
      reuseExistingServer: true,
      timeout: 15_000,
    },
    {
      // Tests run against the production build, loaded the way Hostinger's LiteSpeed lsnode.js
      // loads it: with require(). That fails if the server code ever uses top-level await.
      // The migrations come first: Playwright waits for this server before it runs the global setup,
      // and without its tables the server can't answer.
      command: 'node scripts/db-migrate.ts --test && node -e "require(\'./dist/server/index.js\')"',
      url: `http://127.0.0.1:${port}/api/health`,
      // Production mode needs these set explicitly (SEC-2). Plain http is accepted for APP_ORIGIN
      // only because it's a loopback address.
      env: {
        NODE_ENV: 'production',
        PORT: String(port),
        HOST: '127.0.0.1',
        APP_ORIGIN: `http://127.0.0.1:${port}`,
        // One trusted proxy hop, as on Hostinger. e2e/fixtures.ts gives each test its own
        // X-Forwarded-For address, so tests don't share a rate-limit bucket.
        TRUST_PROXY_HOPS: '1',
        STORAGE_DIR: join(tmpdir(), 'erp-e2e-storage'),
        // Only what went wrong, shown beside the test that failed because of it (stdout below).
        LOG_LEVEL: 'error',
        SMTP_URL: `smtp://127.0.0.1:${mailpit.smtp}`,
        MAIL_FROM: 'ERP System <no-reply@erp.test>',
        // The operator's alerts (T24), caught by Mailpit like every other email.
        OPS_ALERT_EMAIL: 'ops@erp.test',
        // The legal pages' mailbox (T29), required in production like the rest.
        CONTACT_EMAIL: 'privacy@erp.test',
        ...testDatabase,
      },
      reuseExistingServer: false,
      stdout: 'pipe',
      timeout: 60_000,
    },
  ],
});
