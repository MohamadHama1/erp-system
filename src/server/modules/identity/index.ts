// The identity module (spec/SPEC-identity.md). T18 adds company sign-up; sign-in, sessions, 2FA,
// invitations, password reset, permissions and the security log follow in T19–T24.
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import type { Mailer } from '../../mail/mailer.ts';
import { loadBreachedPasswords } from './passwords.ts';
import { registerSignupRoutes } from './signup-routes.ts';

export interface IdentityOptions {
  db: Database;
  mailer: Mailer;
  /** The clock. Tests move it forward; everywhere else it's the real time. */
  now?: () => Date;
}

export function registerIdentity(
  app: FastifyInstance,
  config: AppConfig,
  options: IdentityOptions,
): void {
  // Read now, so a missing or unreadable list stops the app at startup, not at the first sign-up.
  loadBreachedPasswords();
  const pending = new Set<Promise<void>>();
  registerSignupRoutes(app, {
    config,
    db: options.db,
    mailer: options.mailer,
    now: options.now ?? (() => new Date()),
    pending,
  });
  app.addHook('onClose', async () => {
    await Promise.allSettled(pending); // emails already handed over still go out
    options.mailer.close();
  });
}
