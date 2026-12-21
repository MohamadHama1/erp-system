// Security alerts to people (LOG-3, SPEC-identity "T24: design", part 3). Each email goes out in
// its recipient's language and is logged as `alert_sent`, with the recipient's email masked.
// - A change to who is an Owner: every active Owner of the company, and the person concerned.
// - Two-step sign-in locked after 10 wrong codes: that person.
// - An Owner's sign-in on a new device or from a new country: that Owner (sign-in-places.ts).
// - What other modules tell every Owner, in their own words: changed bank details (SPEC-company §8).
// Sending doesn't hold up the answer (delivery.ts); finding the recipients does, briefly.
import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { memberships, users } from '../../db/schema/index.ts';
import type { MailMessage } from '../../mail/mailer.ts';
import { logSecurityEvent, maskEmail } from '../../security/events.ts';
import {
  newSignInEmail,
  ownerChangeEmail,
  twoFactorLockedEmail,
  type NewSignInDetails,
  type OwnerChange,
} from './alert-emails.ts';
import type { Deliver } from './delivery.ts';
import type { EmailLanguage } from './emails.ts';

/** Which alert was sent, as `alert_sent` records it. */
export type AlertKind =
  | 'owner-change'
  | 'two-factor-locked'
  | 'new-sign-in'
  | 'bank-details'
  | 'company-export'
  | 'company-deleted';

/** Who an alert from another module goes to, for writing it in their language. */
export interface AlertRecipient {
  readonly name: string;
  readonly language: EmailLanguage;
}

interface Recipient {
  id: string;
  name: string;
  email: string;
  emailLanguage: EmailLanguage;
}

// Function properties, not methods, so they can be passed around on their own.
export interface Alerts {
  ownerChange: (
    request: FastifyRequest,
    input: {
      companyId: string;
      companyName: string;
      workspace: string;
      actorName: string;
      change: OwnerChange;
      /** The member whose role or account changed, who hears about it even if not an Owner. */
      personId?: string;
    },
  ) => Promise<void>;
  twoFactorLocked: (
    request: FastifyRequest,
    input: { userId: string; companyId: string; companyName: string; minutes: number },
  ) => Promise<void>;
  newSignIn: (
    request: FastifyRequest,
    input: Omit<NewSignInDetails, 'name' | 'resetLink' | 'logLink'> & {
      userId: string;
      companyId: string;
      workspace: string;
    },
  ) => Promise<void>;
  /** An email to every active Owner, written by the module that sends it. */
  toOwners: (
    request: FastifyRequest,
    input: {
      companyId: string;
      kind: AlertKind;
      message: (to: AlertRecipient) => Omit<MailMessage, 'to'>;
    },
  ) => Promise<void>;
  /**
   * An email to every member, switched off or not, such as the company's deletion (SPEC-privacy
   * §7). Their addresses are read when it's called, so call it before anything is deleted.
   */
  toMembers: (
    request: FastifyRequest,
    input: {
      companyId: string;
      kind: AlertKind;
      message: (to: AlertRecipient) => Omit<MailMessage, 'to'>;
    },
  ) => Promise<void>;
}

export interface AlertOptions {
  config: AppConfig;
  db: Database;
  delivererFor: (request: FastifyRequest) => Deliver;
}

/** Runs an alert, logging a failure instead of failing the action that caused it. */
function safely<A extends unknown[]>(
  send: (request: FastifyRequest, ...args: A) => Promise<void>,
): (request: FastifyRequest, ...args: A) => Promise<void> {
  return async (request, ...args) => {
    try {
      await send(request, ...args);
    } catch (error) {
      request.log.error({ err: error }, 'security alert not sent');
    }
  };
}

export function createAlerts(options: AlertOptions): Alerts {
  const alerts = unsafeAlerts(options);
  return {
    ownerChange: safely(alerts.ownerChange),
    twoFactorLocked: safely(alerts.twoFactorLocked),
    newSignIn: safely(alerts.newSignIn),
    toOwners: safely(alerts.toOwners),
    toMembers: safely(alerts.toMembers),
  };
}

function unsafeAlerts({ config, db, delivererFor }: AlertOptions): Alerts {
  const people = {
    id: users.id,
    name: users.name,
    email: users.email,
    emailLanguage: users.emailLanguage,
  };
  const logLink = (workspace: string) => `${config.appOrigin}/c/${workspace}/settings/security-log`;
  const resetLink = `${config.appOrigin}/login/reset`;

  function send(
    request: FastifyRequest,
    to: Recipient,
    message: Omit<MailMessage, 'to'>,
    kind: AlertKind,
    companyId: string,
  ): void {
    delivererFor(request)({ to: to.email, ...message });
    logSecurityEvent(request, 'alert_sent', 'succeeded', {
      companyId,
      alert: kind,
      email: maskEmail(to.email),
    });
  }

  const activeOwners = (companyId: string) =>
    db
      .select(people)
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.companyId, companyId),
          eq(memberships.role, 'owner'),
          eq(memberships.status, 'active'),
        ),
      );

  return {
    async ownerChange(request, input) {
      const owners = await activeOwners(input.companyId);
      const recipients = new Map(owners.map((owner) => [owner.id, owner]));
      if (input.personId !== undefined && !recipients.has(input.personId)) {
        const [person] = await db
          .select(people)
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(
            and(eq(memberships.companyId, input.companyId), eq(memberships.userId, input.personId)),
          );
        if (person !== undefined) recipients.set(person.id, person);
      }
      for (const to of recipients.values()) {
        const message = ownerChangeEmail(to.emailLanguage, {
          name: to.name,
          actorName: input.actorName,
          companyName: input.companyName,
          change: input.change,
          logLink: logLink(input.workspace),
        });
        send(request, to, message, 'owner-change', input.companyId);
      }
    },

    async twoFactorLocked(request, input) {
      const [to] = await db.select(people).from(users).where(eq(users.id, input.userId));
      if (to === undefined) return;
      const message = twoFactorLockedEmail(to.emailLanguage, {
        name: to.name,
        companyName: input.companyName,
        minutes: input.minutes,
        resetLink,
      });
      send(request, to, message, 'two-factor-locked', input.companyId);
    },

    async newSignIn(request, input) {
      const [to] = await db.select(people).from(users).where(eq(users.id, input.userId));
      if (to === undefined) return;
      const message = newSignInEmail(to.emailLanguage, {
        ...input,
        name: to.name,
        resetLink,
        logLink: logLink(input.workspace),
      });
      send(request, to, message, 'new-sign-in', input.companyId);
    },

    async toOwners(request, input) {
      for (const to of await activeOwners(input.companyId)) {
        const message = input.message({ name: to.name, language: to.emailLanguage });
        send(request, to, message, input.kind, input.companyId);
      }
    },

    async toMembers(request, input) {
      const members = await db
        .select(people)
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(eq(memberships.companyId, input.companyId));
      for (const to of members) {
        const message = input.message({ name: to.name, language: to.emailLanguage });
        send(request, to, message, input.kind, input.companyId);
      }
    },
  };
}
