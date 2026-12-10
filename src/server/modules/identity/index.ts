// The identity module (spec/SPEC-identity.md). T18 added company sign-up and T19 sign-in, sessions
// and the session guard; 2FA, invitations, password reset, permissions and the security log follow
// in T20–T24.
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import type { Authenticate } from '../../http/access.ts';
import type { Mailer } from '../../mail/mailer.ts';
import { deriveKey } from '../../security/keys.ts';
import { createAuth } from './auth.ts';
import { createDelivery } from './delivery.ts';
import { loadBreachedPasswords } from './passwords.ts';
import { registerSessionRoutes } from './session-routes.ts';
import { registerSignupRoutes } from './signup-routes.ts';
import { createSessionGuard } from './tenant.ts';
import { createLoginThrottle } from './throttle.ts';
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
      app.addHook('onClose', async () => {
        await Promise.allSettled(pending); // emails already handed over still go out
        mailer.close();
      });
    },
  };
}
