// Builds the Fastify app without starting it, so tests can call it with `app.inject()`.
// The order of the steps follows SPEC-platform §5.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type mysql from 'mysql2/promise';
import type { FastifyRateLimitStoreCtor } from '@fastify/rate-limit';
import Fastify, {
  type FastifyInstance,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import type { AppConfig } from './config/env.ts';
import type { DatabaseHandle } from './db/client.ts';
import { registerAccessGuard, requireAccessDeclarations } from './http/access.ts';
import { registerErrorHandling } from './http/errors.ts';
import { appointmentResolver, dayResolver } from './modules/calendar/appointments.ts';
import { registerCalendarRoutes } from './modules/calendar/routes.ts';
import { logoUploads, registerCompanyRoutes } from './modules/company/routes.ts';
import { registerNoteRoutes } from './modules/customers/notes-routes.ts';
import { registerCustomerRoutes } from './modules/customers/routes.ts';
import { deleteEndedDemos } from './modules/demo/cleanup.ts';
import { registerDemoRoutes } from './modules/demo/routes.ts';
import { expenseResolver, hasExpenses, senderResolver } from './modules/finance/expenses.ts';
import { createReceipts } from './modules/finance/receipts.ts';
import { receiptUploads, registerExpenseRoutes } from './modules/finance/routes.ts';
import { createIdentity, type IdentityOptions } from './modules/identity/index.ts';
import { registerNotificationRoutes } from './modules/notifications/routes.ts';
import { registerInsightsRoutes } from './modules/insights/routes.ts';
import { eraseCompany } from './modules/privacy/erasure.ts';
import { createPrivacyRegistry } from './modules/privacy/handlers.ts';
import {
  deletionsPerHour,
  exportsPerHour,
  registerPrivacyRoutes,
} from './modules/privacy/routes.ts';
import { leaveResolver } from './modules/staff/leave.ts';
import { registerLeaveRoutes } from './modules/staff/leave-routes.ts';
import { invoiceResolver } from './modules/sales/invoices.ts';
import { salesDocuments } from './modules/sales/numbers.ts';
import { registerSalesRoutes } from './modules/sales/routes.ts';
import { keepLeaveAsIn } from './modules/staff/retention.ts';
import { registerStaffRoutes } from './modules/staff/routes.ts';
import { registerCommentRoutes } from './modules/tasks/comments-routes.ts';
import { registerTaskRoutes } from './modules/tasks/routes.ts';
import { taskResolver } from './modules/tasks/tasks.ts';
import { runDailyJob } from './jobs/daily.ts';
import { registerJobRoutes } from './jobs/routes.ts';
import { listStaticFiles, registerClient } from './http/static.ts';
import { registerValidation } from './http/validation.ts';
import { pathOnly, registerRequestLogging } from './logger.ts';
import { registerCsrf } from './security/csrf.ts';
import { logSecurityEvent } from './security/events.ts';
import { createFieldCipher } from './security/field-crypto.ts';
import { registerSecurityHeaders } from './security/headers.ts';
import { deriveKey } from './security/keys.ts';
import { overLimitFor, registerRateLimit } from './security/rate-limit.ts';
import { registerOpsAlerts } from './security/ops-alerts.ts';
import { registerSecurityLog, type SecurityLogOptions } from './security/security-log.ts';
import { appVersion } from './version.ts';

/** dist/client, the same path from src/server (development) and dist/server (production). */
export const defaultClientDir = fileURLToPath(new URL('../../dist/client', import.meta.url));

export const limits = {
  /** INP-1: request bodies are capped at 1 MB. Upload routes raise it for themselves only. */
  bodyLimit: 1_048_576,
  /** Well under Hostinger's 120 s limit (§5.7). */
  requestTimeout: 30_000,
  keepAliveTimeout: 5_000,
} as const;

export interface AppOptions {
  /** Folder with the built React app. When it doesn't exist (e.g. in API tests), no pages are served. */
  clientDir?: string;
  logger?: FastifyServerOptions['logger'];
  /** The database, for /api/health. Always set in development and production. */
  database?: Pick<DatabaseHandle, 'ping'>;
  /**
   * The shared rate-limit store (RATE-1): `databaseStore(db)` from security/rate-limit.ts.
   * Only tests may leave it out and count in memory. Anywhere else buildApp refuses to start.
   */
  rateLimitStore?: FastifyRateLimitStoreCtor;
  /**
   * Where security events are stored (LOG-1, LOG-4): security/security-log.ts. index.ts always
   * passes it. Only tests may leave it out, and then events go to the app log only.
   */
  securityLog?: SecurityLogOptions;
  /**
   * The identity module's database and mailer (SPEC-identity). index.ts always passes them; tests
   * without a database leave them out, and then the identity routes don't exist.
   */
  identity?: IdentityOptions;
  /**
   * What the daily job needs beyond identity's database (SPEC-privacy §9–§11, T30): a connection of
   * its own for the lock and the dump. index.ts always passes it; without it the route doesn't exist.
   */
  jobs?: { exactConnection: () => Promise<mysql.Connection> };
}

/** How long /api/health waits for the database before answering 503. */
export const healthCheckTimeoutMs = 3_000;

function withTimeout(promise: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function buildApp(
  config: AppConfig,
  options: AppOptions = {},
): Promise<FastifyInstance> {
  if (options.rateLimitStore === undefined && config.nodeEnv !== 'test') {
    throw new Error('A shared rate-limit store is required outside tests (RATE-1)');
  }
  if (options.securityLog === undefined && config.nodeEnv !== 'test') {
    throw new Error('The security log is required outside tests (LOG-1, LOG-4)');
  }

  const app = Fastify({
    logger: options.logger ?? false,
    // Fastify's own request logs are off. registerRequestLogging writes one line per request
    // instead, without query strings (LOG-2).
    logController: new Fastify.LogController({ disableRequestLogging: true }),
    genReqId: () => randomUUID(),
    requestIdHeader: false, // never trust a request ID sent by the client
    // Trust exactly the configured number of proxy hops, never "all" (§5 step 2, RATE-1).
    // Hop 0 is the socket peer, so with 1 hop the client is the rightmost X-Forwarded-For entry.
    trustProxy: (_address: string, hop: number) => hop < config.trustProxyHops,
    ...limits,
  });

  // Must come before any route is added, so no route can skip it.
  requireAccessDeclarations(app);
  registerValidation(app);
  // Before every other hook, so every security event a request logs is also stored.
  if (options.securityLog !== undefined) registerSecurityLog(app, options.securityLog);
  // Counts refused sign-ins and server errors for the operator (LOG-3). The mailer is identity's.
  registerOpsAlerts(app, {
    to: config.opsAlertEmail,
    mailer: options.identity?.mailer,
    ...(options.identity?.now === undefined ? {} : { now: options.identity.now }),
  });

  // onRequest hooks run in this order (§5). The ID and headers come first, so every answer
  // carries them, including 429, 503, 403 and 401.
  app.addHook('onRequest', (request, reply, done) => {
    void reply.header('x-request-id', request.id);
    done();
  });
  const requestedDir = options.clientDir ?? defaultClientDir;
  const clientDir = existsSync(requestedDir) ? requestedDir : undefined;
  // Built static files don't count toward the general limit (owner-approved, chat.md T10): only
  // an exact GET or HEAD for a file that exists in the build. The page, the API, missing files
  // and anything else still count.
  const staticFiles = clientDir ? listStaticFiles(clientDir) : new Set<string>();

  await registerSecurityHeaders(app);
  const bucketKey = deriveKey(config.cookieSecret, 'rate-limit-bucket');
  await registerRateLimit(app, {
    hashKey: bucketKey,
    ...(options.rateLimitStore ? { store: options.rateLimitStore } : {}),
    isExempt: (request) =>
      (request.method === 'GET' || request.method === 'HEAD') &&
      staticFiles.has(pathOnly(request.url)),
  });
  await registerCsrf(app, config); // Origin check + CSRF token on write requests
  // Without identity (API tests with no database), every non-public route answers 401.
  const identity =
    options.identity === undefined ? undefined : createIdentity(config, options.identity, app.log);
  registerAccessGuard(app, identity?.authenticate, identity?.authorize);
  registerRequestLogging(app);

  identity?.register(app);
  if (identity !== undefined && options.identity !== undefined) {
    const { db, now = () => new Date() } = options.identity;
    const { names, resolvers } = identity.notificationSources;
    registerNotificationRoutes(app, {
      // Each module resolves its own kinds of item (SPEC-notifications §4).
      sources: {
        names,
        resolvers: {
          ...resolvers,
          leave: leaveResolver(identity.contacts),
          task: taskResolver,
          invoice: invoiceResolver,
          appointment: appointmentResolver,
          day: dayResolver,
          expense: expenseResolver,
          sender: senderResolver(names),
        },
      },
      now,
    });
    registerCompanyRoutes(app, {
      config,
      transaction: identity.companyTransaction,
      alerts: identity.alerts,
      documents: {
        ...salesDocuments,
        // An expense's amounts and VAT belong to the country as well (SPEC-finance §10).
        any: async (scope) => (await salesDocuments.any(scope)) || (await hasExpenses(scope)),
      },
      onCountryChange: keepLeaveAsIn,
      logoLimit: (companyId, at) =>
        overLimitFor(
          db,
          { scope: 'company-logo', value: companyId, ...logoUploads, hashKey: bucketKey },
          at,
        ),
      roomForUpload: identity.roomForUpload,
      now,
    });
    registerCustomerRoutes(app, { config, now });
    registerNoteRoutes(app, { names, now });
    const staff = {
      contacts: identity.contacts,
      transaction: identity.companyTransaction,
      config,
      now,
    };
    registerStaffRoutes(app, staff);
    registerLeaveRoutes(app, staff);
    const work = { names, transaction: identity.companyTransaction, now };
    registerTaskRoutes(app, work);
    registerCommentRoutes(app, work);
    registerSalesRoutes(app, { ...work, config });
    registerCalendarRoutes(app, work);
    registerExpenseRoutes(app, {
      ...work,
      config,
      uploadLimit: (userId, at) =>
        overLimitFor(
          db,
          { scope: 'receipts', value: userId, ...receiptUploads, hashKey: bucketKey },
          at,
        ),
      roomForUpload: identity.roomForUpload,
    });
    registerInsightsRoutes(app, work);
    // Export and deletion (SPEC-privacy, T28): every module that stores personal data registers
    // its handler; identity's comes first and is erased last.
    const privacy = createPrivacyRegistry(config, identity.personalData.handler);
    const companyLimit =
      (scope: string, limit: { max: number; timeWindow: number }) =>
      (companyId: string, at: Date) =>
        overLimitFor(db, { scope, value: companyId, ...limit, hashKey: bucketKey }, at);
    registerPrivacyRoutes(app, {
      config,
      registry: privacy,
      transaction: identity.personalData.erasureTransaction,
      memberById: identity.personalData.memberById,
      invitationCompany: identity.personalData.invitationCompany,
      alerts: identity.alerts,
      limits: {
        exports: companyLimit('privacy-exports', exportsPerHour),
        deletions: companyLimit('privacy-deletions', deletionsPerHour),
      },
      appVersion,
      now,
    });
    // Demo companies (SPEC-website §9, T24d): deleted as an Owner deletes theirs (SPEC-privacy §7).
    const erase = (companyId: string, at: Date) =>
      eraseCompany(privacy, identity.personalData.erasureTransaction, { companyId, now: at });
    const cipher = createFieldCipher(config.dataKey);
    registerDemoRoutes(app, {
      bucketKey,
      demos: identity.demos,
      startSession: identity.demos.startSession,
      sources: {
        cipher,
        transaction: identity.companyTransaction,
        receipts: createReceipts({ cipher, storageDir: config.storageDir }),
      },
      erase,
      now,
    });
    const cleanUpDemos = (request: FastifyRequest, at: Date) =>
      deleteEndedDemos({ demos: identity.demos, erase, log: request.log }, at, (companyId) =>
        logSecurityEvent(request, 'demo_deleted', 'succeeded', { companyId }),
      );
    // The daily job: backups, then retention (SPEC-privacy §9–§11, T30).
    const { jobs } = options;
    if (jobs !== undefined) {
      const { mailer } = options.identity;
      registerJobRoutes(app, {
        config,
        bucketKey,
        cleanUpDemos: (request) => cleanUpDemos(request, now()),
        runDaily: (request) =>
          runDailyJob({
            db,
            cleanUpDemos: (at) => cleanUpDemos(request, at),
            exactConnection: jobs.exactConnection,
            storageDir: config.storageDir,
            backupKey: config.backupKey,
            alert: async (email) => {
              app.log.warn({ alert: 'ops-daily-job' }, email.subject);
              if (config.opsAlertEmail !== undefined) {
                await mailer.send({ to: config.opsAlertEmail, ...email });
              }
            },
            log: app.log,
            now,
          }),
      });
    }
  }

  registerErrorHandling(app, clientDir);
  if (clientDir !== undefined) {
    await registerClient(app, clientDir, config.contactEmail);
  }

  // ok, or 503 when the database doesn't answer. No version and no details either way (§5.7).
  app.get('/api/health', { config: { access: 'public' } }, async (request, reply) => {
    if (options.database === undefined) return { status: 'ok' };
    try {
      await withTimeout(options.database.ping(), healthCheckTimeoutMs);
      return { status: 'ok' };
    } catch (error) {
      request.log.error({ err: error }, 'health check: database unavailable');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  return app;
}
