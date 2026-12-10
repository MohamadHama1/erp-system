// The identity module (spec/SPEC-identity.md). T18 added company sign-up, T19 sign-in, sessions
// and the session guard, and T20 two-factor authentication; invitations, password reset,
// permissions and the security log follow in T21–T24.
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import type { Authenticate } from '../../http/access.ts';
import type { Mailer } from '../../mail/mailer.ts';
import { deriveKey } from '../../security/keys.ts';
import { authSecret, createAuth } from './auth.ts';
import { createBackupCodeCipher } from './backup-codes.ts';
import { createDelivery } from './delivery.ts';
import { loadBreachedPasswords } from './passwords.ts';
import { registerSessionRoutes } from './session-routes.ts';
import { registerSignupRoutes } from './signup-routes.ts';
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
}

export interface Identity {
  /** The session guard, for the access check on every non-public route (app.ts). */
  readonly authenticate: Authenticate;
  /** Adds identity's routes. */
  register(app: FastifyInstance): void;
}

export function createIdentity(config: AppConfig, options: IdentityOptions): Identity {
  // Read now, so a missing or unreadable list stops the app at startup, not at the first sign-up.
  loadBreachedPasswords();
  const { db, mailer } = options;
  const now = options.now ?? (() => new Date());
  const auth = createAuth({ config, db, now });

  return {
    authenticate: createSessionGuard({ auth, config, db, now }),
    register(app) {
      app.decorateRequest('identity', null);
      app.decorateRequest('company', null);
      const pending = new Set<Promise<void>>();
      const delivererFor = createDelivery(mailer, pending);
      registerSignupRoutes(app, { auth, config, db, mailer, now, pending });
      registerWorkspaceRoutes(app, { config, db, now, delivererFor });
      registerSessionRoutes(app, {
        auth,
        config,
        db,
        throttle: createLoginThrottle(db, deriveKey(config.cookieSecret, 'login-throttle'), now),
        delivererFor,
      });
      registerTwoFactorRoutes(app, {
        auth,
        config,
        db,
        now,
        setup: createTwoFactorSetup(
          db,
          authSecret(config),
          createBackupCodeCipher(deriveKey(config.cookieSecret, 'backup-codes')),
        ),
      });
      app.addHook('onClose', async () => {
        await Promise.allSettled(pending); // emails already handed over still go out
        mailer.close();
      });
    },
  };
}
