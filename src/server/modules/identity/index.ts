// The identity module (spec/SPEC-identity.md). T18 added company sign-up, T19 sign-in, sessions
// and the session guard, T20 two-factor authentication, T21 invitations and members, with the
// first permission, T22 password reset, T23 the full permission matrix, and T24 the Owner's
// security log page and the security alerts. T26 gave the notifications its names and members.
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { can } from '../../../shared/identity/permissions.ts';
import type { Authenticate, Authorize } from '../../http/access.ts';
import type { Mailer } from '../../mail/mailer.ts';
import { loadCountryLookup, type CountryLookup } from '../../security/geo.ts';
import { deriveKey } from '../../security/keys.ts';
import { deleteExpiredNotifications } from '../notifications/retention.ts';
import type { NotificationSources } from '../notifications/resolve.ts';
import { authSecret, createAuth } from './auth.ts';
import { createBackupCodeCipher } from './backup-codes.ts';
import { createAfterAnswer, createDelivery } from './delivery.ts';
import { createAlerts, type Alerts } from './alerts.ts';
import { companyTransaction, type CompanyTransaction } from './company-record.ts';
import { identityPersonalData, type IdentityPersonalData } from './personal-data.ts';
import { registerInvitationRoutes } from './invitation-routes.ts';
import { registerMemberRoutes } from './members-routes.ts';
import { identityNotificationSources } from './notification-sources.ts';
import { registerPasswordResetRoutes } from './password-reset-routes.ts';
import { registerSecurityLogRoutes } from './security-log-routes.ts';
import { loadBreachedPasswords } from './passwords.ts';
import { registerSessionRoutes } from './session-routes.ts';
import { registerSignupRoutes } from './signup-routes.ts';
import { createSignInPlaces, deleteStaleSignInPlaces } from './sign-in-places.ts';
import { createSessionGuard } from './tenant.ts';
import { createLoginThrottle } from './throttle.ts';
import { registerTwoFactorRoutes } from './two-factor-routes.ts';
import { createTwoFactorSetup } from './two-factor.ts';
import { registerWorkspaceRoutes } from './workspace-routes.ts';

export interface IdentityOptions {
  db: Database;
  mailer: Mailer;
  /** The clock. Tests move it forward; everywhere else it's the real time. */
  now?: () => Date;
  /** The country of an IP address. DB-IP's committed data unless a test gives its own. */
  countryOf?: CountryLookup;
  /**
   * How often to delete Owners' devices and countries unused for 400 days, and notifications past
   * their 90 days (until T30's retention job). None if not set.
   */
  cleanupEveryMs?: number;
}

export interface Identity {
  /** The session guard, for the access check on every non-public route (app.ts). */
  readonly authenticate: Authenticate;
  /** Whether the signed-in role holds a permission (the matrix in shared/identity/permissions). */
  readonly authorize: Authorize;
  /** Names and members for the notification list (SPEC-notifications §4). */
  readonly notificationSources: NotificationSources;
  /** The company's own row with its scope, for the company module's settings (T27). */
  readonly companyTransaction: CompanyTransaction;
  /** Emails to people about security (LOG-3), such as every Owner hearing of new bank details. */
  readonly alerts: Alerts;
  /** Identity's personal data, and the transaction every deletion runs in (SPEC-privacy, T28). */
  readonly personalData: IdentityPersonalData;
  /** Adds identity's routes. */
  register(app: FastifyInstance): void;
}

export function createIdentity(config: AppConfig, options: IdentityOptions): Identity {
  // Read now, so a missing or unreadable list stops the app at startup, not at the first sign-up.
  loadBreachedPasswords();
  const countryOf = options.countryOf ?? loadCountryLookup();
  const { db, mailer } = options;
  const now = options.now ?? (() => new Date());
  const auth = createAuth({ config, db, now });
  // Emails handed over but not yet sent; closing the app waits for them.
  const pending = new Set<Promise<void>>();
  const delivererFor = createDelivery(mailer, pending);
  const alerts = createAlerts({ config, db, delivererFor });

  return {
    authenticate: createSessionGuard({ auth, config, db, now }),
    authorize: (request, permission) =>
      request.identity !== null && can(request.identity.role, permission),
    notificationSources: identityNotificationSources(db),
    companyTransaction: companyTransaction(db),
    alerts,
    personalData: identityPersonalData({
      db,
      throttleKey: deriveKey(config.cookieSecret, 'login-throttle'),
    }),
    register(app) {
      app.decorateRequest('identity', null);
      app.decorateRequest('company', null);
      const afterAnswerFor = createAfterAnswer(pending);
      const throttle = createLoginThrottle(
        db,
        deriveKey(config.cookieSecret, 'login-throttle'),
        now,
      );
      const signInPlace = createSignInPlaces({ config, db, alerts, countryOf, now });
      registerSignupRoutes(app, { auth, config, db, mailer, now, pending, signInPlace });
      registerWorkspaceRoutes(app, { config, db, now, delivererFor });
      registerSessionRoutes(app, { auth, config, db, throttle, delivererFor, signInPlace });
      registerTwoFactorRoutes(app, {
        auth,
        config,
        db,
        now,
        signInPlace,
        alerts,
        setup: createTwoFactorSetup(
          db,
          authSecret(config),
          createBackupCodeCipher(deriveKey(config.cookieSecret, 'backup-codes')),
        ),
      });
      registerMemberRoutes(app, { config, db, now, delivererFor, alerts });
      registerInvitationRoutes(app, { auth, config, db, now, signInPlace });
      registerPasswordResetRoutes(app, { config, db, now, throttle, delivererFor, afterAnswerFor });
      registerSecurityLogRoutes(app, { db });
      let cleanup: NodeJS.Timeout | undefined;
      const cleanUp = async () => {
        try {
          await deleteStaleSignInPlaces(db, now());
        } catch (error) {
          app.log.error({ err: error }, 'stale devices and countries not deleted');
        }
        try {
          await deleteExpiredNotifications(db, now());
        } catch (error) {
          app.log.error({ err: error }, 'expired notifications not deleted');
        }
      };
      const { cleanupEveryMs } = options;
      if (cleanupEveryMs !== undefined) {
        app.addHook('onReady', async () => {
          await cleanUp();
          cleanup = setInterval(() => void cleanUp(), cleanupEveryMs);
          cleanup.unref();
        });
      }
      app.addHook('onClose', async () => {
        clearInterval(cleanup);
        await Promise.allSettled(pending); // emails already handed over still go out
        mailer.close();
      });
    },
  };
}
