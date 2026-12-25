// Server entry point: check the environment, connect the database, build the app, listen,
// and shut down cleanly.
//
// No top-level `await` in this file or anything it imports: Hostinger starts the app through
// LiteSpeed's lsnode.js, which loads it with require(), and Node can't require() an ES module
// that uses top-level await (ERR_REQUIRE_ASYNC_MODULE). The e2e tests load it the same way.
// On Hostinger, lsnode also takes over listen() and binds a Unix socket, so PORT/HOST only matter locally.
import { buildApp } from './app.ts';
import { ConfigError, loadConfig } from './config/env.ts';
import { createDatabase } from './db/client.ts';
import { loggedError, loggerOptions } from './logger.ts';
import { smtpMailer } from './mail/mailer.ts';
import { databaseStore } from './security/rate-limit.ts';

async function main(): Promise<void> {
  // SEC-2: refuse to start on a missing or invalid variable. The message never contains values.
  const config = loadConfig(process.env);
  if (!config.database) throw new ConfigError(['missing DB_NAME']);
  if (!config.mail) throw new ConfigError(['missing SMTP_URL']);

  const database = createDatabase(config.database);
  const app = await buildApp(config, {
    logger: loggerOptions(config.logLevel),
    database,
    rateLimitStore: databaseStore(database.db), // shared by every process (RATE-1)
    // Stored security events (LOG-1). The daily job deletes those over 90 days old (LOG-4).
    securityLog: { db: database.db },
    identity: { db: database.db, mailer: smtpMailer(config.mail) },
    // The nightly backup and retention, started by hPanel's cron (SPEC-privacy §9–§11).
    jobs: { exactConnection: database.exactConnection },
  });
  app.addHook('onClose', async () => {
    await database.close();
  });

  let closing = false;
  async function shutdown(signal: string): Promise<void> {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'shutting down');
    await app.close(); // finishes requests in flight, then closes the database pool
    process.exit(0);
  }
  process.once('SIGTERM', (signal) => void shutdown(signal));
  process.once('SIGINT', (signal) => void shutdown(signal));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    console.error(`Server not started. ${error.message}`);
  } else {
    console.error('Server failed to start', loggedError(error));
  }
  process.exit(1);
});
