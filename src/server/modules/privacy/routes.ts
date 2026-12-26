// Export and deletion routes (SPEC-privacy §5–§7, §13, §14, T28; customers' from T32), and the staff
// notice (§8.2, T29). Export and deletion are the Owner's: `privacy:export` and `privacy:delete` are
// theirs alone, and the access guard refuses everyone else with a logged 403. Every member reads the
// notice. Every one that hands out or deletes data needs a code confirmed in the last 5 minutes
// (ADM-2), and goes through the company scope (TEN-1): another company's member or customer answers
// 404. The global CSRF and Origin checks cover every POST (SES-3); GET only reads.
// - Exports are written into the response as they're made, never stored. 10 per hour per company.
// - A member's deletion needs their email typed, and a customer's their name; 20 per hour per
//   company, both together. Not yourself.
// - The company's deletion needs its workspace address typed and the export ticked. Every member
//   is emailed first; then every row goes in one transaction, then the files, then the session.
import { PassThrough } from 'node:stream';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { customerParams } from '../../../shared/customers/customer.ts';
import { invitationLookupBody, memberParams } from '../../../shared/identity/members.ts';
import { workspaceParams } from '../../../shared/identity/session.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import {
  deleteCompanyBody,
  eraseCustomerBody,
  eraseMemberBody,
  exportBody,
  sameName,
  type CustomerErasurePreview,
  type ErasureDone,
  type ErasurePreview,
} from '../../../shared/privacy/api.ts';
import type { AppConfig } from '../../config/env.ts';
import { memberships } from '../../db/schema/index.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent, maskEmail } from '../../security/events.ts';
import { deriveKey } from '../../security/keys.ts';
import { strictLimit } from '../../security/rate-limit.ts';
import { readNoticeDetails } from '../company/notice-details.ts';
import { customerNamed } from '../customers/personal-data.ts';
import { unsettledWith } from '../finance/personal-data.ts';
import { projectsLinkedTo } from '../tasks/personal-data.ts';
import type { Alerts } from '../identity/alerts.ts';
import { sessionCookieName } from '../identity/auth.ts';
import type { IdentityPersonalData, PrivacyMember } from '../identity/personal-data.ts';
import { requireRecentReauth } from '../identity/reauth.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { signedIn, type RequestIdentity } from '../identity/tenant.ts';
import { companyDeletedEmail, companyExportEmail } from './emails.ts';
import { eraseCompany, erasePerson, previewErasure } from './erasure.ts';
import { exportFileName, writeExport, type ExportScope } from './export.ts';
import { staffNotice } from './notice.ts';
import type { PersonalDataRegistry } from './registry.ts';
import {
  CompanyGoneError,
  type ErasureTransaction,
  type ExportContext,
  type Subject,
} from './types.ts';

const minute = 60_000;
const hour = 60 * minute;
/** Exports per company and hour (§13). */
export const exportsPerHour = { max: 10, timeWindow: hour } as const;
/** Person deletions per company and hour (§13). */
export const deletionsPerHour = { max: 20, timeWindow: hour } as const;

/** A per-company limit: the wait in ms when it's reached, otherwise undefined. */
export type CompanyLimit = (companyId: string, at: Date) => Promise<number | undefined>;

export interface PrivacyRouteOptions {
  config: AppConfig;
  registry: PersonalDataRegistry;
  transaction: ErasureTransaction;
  /** A member by their membership's ID, with their name and email (identity's). */
  memberById: (scope: CompanyScope, membershipId: string) => Promise<PrivacyMember | undefined>;
  /** The company a working invitation link is for, with its scope (identity's). */
  invitationCompany: IdentityPersonalData['invitationCompany'];
  alerts: Alerts;
  limits: { exports: CompanyLimit; deletions: CompanyLimit };
  appVersion: string;
  now: () => Date;
}

/** The day in the company's own time zone, as YYYY-MM-DD, for the file's name. */
function localDay(country: 'SE' | 'DE', at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: getJurisdiction(country).timeZone }).format(
    at,
  );
}

const sameEmail = (typed: string, email: string) =>
  typed.trim().toLowerCase() === email.toLowerCase();

export function registerPrivacyRoutes(app: FastifyInstance, options: PrivacyRouteOptions): void {
  const { config, registry, transaction, memberById, invitationCompany, alerts, limits } = options;
  const { appVersion, now } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const bucketKey = deriveKey(config.cookieSecret, 'rate-limit-bucket');
  const cookieName = sessionCookieName(config);
  const logLink = (workspace: string) => `${config.appOrigin}/c/${workspace}/settings/security-log`;

  const contextOf = (me: RequestIdentity & { company: CompanyScope }, at: Date): ExportContext => ({
    scope: me.company,
    company: {
      id: me.companyId,
      name: me.companyName,
      workspace: me.workspace,
      country: me.country,
    },
    now: at,
  });

  /** False, having answered 429, when the company has used this hour's allowance. */
  async function withinLimit(
    request: FastifyRequest,
    reply: FastifyReply,
    limit: { check: CompanyLimit; name: string },
    companyId: string,
    at: Date,
  ): Promise<boolean> {
    const waitMs = await limit.check(companyId, at);
    if (waitMs === undefined) return true;
    logSecurityEvent(request, 'rate_limit_exceeded', 'blocked', { companyId, limit: limit.name });
    void reply.header('retry-after', Math.max(1, Math.ceil(waitMs / 1000)));
    await sendError(request, reply, 429);
    return false;
  }

  /**
   * Deletes a person once what was typed is right: a fresh code, the hourly limit, then every
   * module in one transaction. False when it has already answered with a refusal.
   */
  async function erase(
    request: FastifyRequest,
    reply: FastifyReply,
    at: Date,
    subject: Subject,
    isThere: (scope: CompanyScope) => Promise<boolean>,
  ): Promise<boolean> {
    const me = signedIn(request);
    if (!(await requireRecentReauth(request, reply, me, at))) return false;
    const limit = { check: limits.deletions, name: 'privacy-deletions' };
    if (!(await withinLimit(request, reply, limit, me.companyId, at))) return false;
    let result;
    try {
      result = await erasePerson(registry, transaction, {
        companyId: me.companyId,
        actorUserId: me.userId,
        subject,
        isThere,
        now: at,
      });
    } catch (error) {
      if (!(error instanceof CompanyGoneError)) throw error;
      await sendError(request, reply, 404);
      return false;
    }
    if (!result.ok) {
      if (result.reason === 'own') {
        await sendError(request, reply, 403, { code: 'CANNOT_DELETE_OWN' });
      } else {
        // Deleted meanwhile by another Owner, or the one asking was.
        await sendError(request, reply, result.reason === 'gone' ? 404 : 403);
      }
      return false;
    }
    for (const leftover of result.leftovers) {
      request.log.error({ err: leftover }, 'a deleted person’s file was left behind');
    }
    return true;
  }

  routes.post(
    '/api/c/:workspace/privacy/export',
    { config: { access: 'privacy:export' }, schema: { params: workspaceParams, body: exportBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const at = now();
      const body = request.body;
      let scope: ExportScope = { kind: 'company' };
      if (body.scope === 'member') {
        const member = await memberById(me.company, body.memberId);
        if (member === undefined) return sendError(request, reply, 404);
        scope = {
          kind: 'member',
          subject: { kind: 'member', userId: member.userId },
          name: member.name,
        };
      }
      if (body.scope === 'customer') {
        const customer = await customerNamed(me.company, body.customerId);
        if (customer === undefined) return sendError(request, reply, 404);
        scope = {
          kind: 'customer',
          subject: { kind: 'customer', customerId: customer.id },
          name: customer.name,
        };
      }
      if (!(await requireRecentReauth(request, reply, me, at))) return reply;
      const limit = { check: limits.exports, name: 'privacy-exports' };
      if (!(await withinLimit(request, reply, limit, me.companyId, at))) return reply;

      // Logged, and the Owners told, before a byte goes out: a download stopped halfway has still
      // handed over data.
      logSecurityEvent(request, 'privacy_exported', 'succeeded', {
        userId: me.userId,
        companyId: me.companyId,
        scope: scope.kind,
        ...(scope.kind === 'member' ? { memberId: scope.subject.userId } : {}),
        ...(scope.kind === 'customer' ? { customerId: scope.subject.customerId } : {}),
      });
      if (scope.kind === 'company') {
        await alerts.toOwners(request, {
          companyId: me.companyId,
          kind: 'company-export',
          message: (to) =>
            companyExportEmail(to, {
              actorName: me.name,
              companyName: me.companyName,
              at,
              logLink: logLink(me.workspace),
            }),
        });
      }

      const stream = new PassThrough();
      writeExport(stream, {
        handlers: registry.forExport(),
        ctx: contextOf(me, at),
        scope,
        language: body.language,
        appVersion,
      }).catch((error: unknown) => {
        // The download breaks off rather than ending as a ZIP that looks whole.
        request.log.error({ err: error }, 'export failed');
        stream.destroy(error instanceof Error ? error : new Error('export failed'));
      });
      const name = exportFileName(me.workspace, scope, localDay(me.country, at));
      // `inline`, not `attachment`: the page fetches the ZIP and saves it itself, under this name.
      // A download manager on the computer can take an `attachment` answer over, and the page then
      // gets an empty 204 instead (seen with IDM).
      return reply
        .header('content-type', 'application/zip')
        .header('content-disposition', `inline; filename="${name}"`)
        .header('cache-control', 'no-store')
        .send(stream);
    },
  );

  routes.get(
    '/api/c/:workspace/privacy/members/:id/erasure',
    { config: { access: 'privacy:delete' }, schema: { params: memberParams } },
    async (request, reply) => {
      const me = signedIn(request);
      const member = await memberById(me.company, request.params.id);
      if (member === undefined) return sendError(request, reply, 404);
      if (member.userId === me.userId) {
        return sendError(request, reply, 403, { code: 'CANNOT_DELETE_OWN' });
      }
      const [outcomes, unsettled] = await Promise.all([
        previewErasure(registry, contextOf(me, now()), { kind: 'member', userId: member.userId }),
        unsettledWith(me.company, member.userId),
      ]);
      void reply.header('cache-control', 'no-store');
      const { name, email } = member;
      return { name, email, outcomes, expenses: unsettled } satisfies ErasurePreview;
    },
  );

  routes.post(
    '/api/c/:workspace/privacy/members/:id/erase',
    {
      config: { access: 'privacy:delete' },
      schema: { params: memberParams, body: eraseMemberBody },
    },
    async (request, reply) => {
      const me = signedIn(request);
      const at = now();
      const member = await memberById(me.company, request.params.id);
      if (member === undefined) return sendError(request, reply, 404);
      if (member.userId === me.userId) {
        return sendError(request, reply, 403, { code: 'CANNOT_DELETE_OWN' });
      }
      if (!sameEmail(request.body.email, member.email)) {
        return sendError(request, reply, 422, { fields: { 'body.email': 'mismatch' } });
      }
      const subject = { kind: 'member', userId: member.userId } as const;
      const erased = await erase(request, reply, at, subject, async (scope) => {
        return (await scope.count(memberships, eq(memberships.userId, member.userId))) > 0;
      });
      if (!erased) return reply;
      logSecurityEvent(request, 'privacy_person_deleted', 'succeeded', {
        userId: me.userId,
        companyId: me.companyId,
        memberId: member.userId,
        email: maskEmail(member.email),
      });
      void reply.header('cache-control', 'no-store');
      return { name: member.name } satisfies ErasureDone;
    },
  );

  // A customer (SPEC-customers §7, T32): the same flow, confirmed by typing their name.
  routes.get(
    '/api/c/:workspace/privacy/customers/:id/erasure',
    { config: { access: 'privacy:delete' }, schema: { params: customerParams } },
    async (request, reply) => {
      const me = signedIn(request);
      const customer = await customerNamed(me.company, request.params.id);
      if (customer === undefined) return sendError(request, reply, 404);
      const [outcomes, projects] = await Promise.all([
        previewErasure(registry, contextOf(me, now()), {
          kind: 'customer',
          customerId: customer.id,
        }),
        projectsLinkedTo(me.company, customer.id),
      ]);
      void reply.header('cache-control', 'no-store');
      return { name: customer.name, outcomes, projects } satisfies CustomerErasurePreview;
    },
  );

  routes.post(
    '/api/c/:workspace/privacy/customers/:id/erase',
    {
      config: { access: 'privacy:delete' },
      schema: { params: customerParams, body: eraseCustomerBody },
    },
    async (request, reply) => {
      const me = signedIn(request);
      const at = now();
      const customer = await customerNamed(me.company, request.params.id);
      if (customer === undefined) return sendError(request, reply, 404);
      if (!sameName(request.body.name, customer.name)) {
        return sendError(request, reply, 422, { fields: { 'body.name': 'mismatch' } });
      }
      const subject = { kind: 'customer', customerId: customer.id } as const;
      const erased = await erase(request, reply, at, subject, async (scope) => {
        return (await customerNamed(scope, customer.id)) !== undefined;
      });
      if (!erased) return reply;
      logSecurityEvent(request, 'privacy_customer_deleted', 'succeeded', {
        userId: me.userId,
        companyId: me.companyId,
        customerId: customer.id,
      });
      void reply.header('cache-control', 'no-store');
      return { name: customer.name } satisfies ErasureDone;
    },
  );

  routes.post(
    '/api/c/:workspace/privacy/company/delete',
    {
      config: { access: 'privacy:delete' },
      schema: { params: workspaceParams, body: deleteCompanyBody },
    },
    async (request, reply) => {
      const me = signedIn(request);
      const at = now();
      if (request.body.workspace.trim().toLowerCase() !== me.workspace) {
        return sendError(request, reply, 422, { fields: { 'body.workspace': 'mismatch' } });
      }
      // Its rate limit is re-authentication's own (§13).
      if (!(await requireRecentReauth(request, reply, me, at))) return reply;

      // Every member hears first, while their addresses still exist (§7).
      await alerts.toMembers(request, {
        companyId: me.companyId,
        kind: 'company-deleted',
        message: (to) =>
          companyDeletedEmail(to, { actorName: me.name, companyName: me.companyName }),
      });
      let leftovers: unknown[];
      try {
        ({ leftovers } = await eraseCompany(registry, transaction, {
          companyId: me.companyId,
          now: at,
        }));
      } catch (error) {
        if (error instanceof CompanyGoneError) return sendError(request, reply, 404);
        throw error;
      }
      for (const leftover of leftovers) {
        request.log.error({ err: leftover }, 'a deleted company’s files were left behind');
      }
      logSecurityEvent(request, 'privacy_company_deleted', 'succeeded', {
        userId: me.userId,
        companyId: me.companyId,
      });
      void reply.clearCookie(cookieName, {
        path: '/',
        httpOnly: true,
        sameSite: 'strict',
        secure: config.nodeEnv === 'production',
      });
      return reply.code(204).send();
    },
  );

  // The staff privacy notice (§8.2, T29): every member reads their own company's. Only the company's
  // address, contact and federal state are read, and nothing encrypted.
  routes.get(
    '/api/c/:workspace/privacy/notice',
    { config: { access: 'authenticated' }, schema: { params: workspaceParams } },
    async (request, reply) => {
      const me = signedIn(request);
      const details = await readNoticeDetails(me.company);
      void reply.header('cache-control', 'no-store');
      return staffNotice(registry, { name: me.companyName, country: me.country }, details);
    },
  );

  // The same notice through an invitation link, so the person can read it before joining (Art. 13).
  // It shares the invitation lookup's limit (§13) and answers a link that doesn't work as the
  // lookup does, whatever the reason.
  routes.post(
    '/api/invitations/notice',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('invitation-lookup', 10, 15 * minute, bucketKey),
      },
      schema: { body: invitationLookupBody },
    },
    async (request, reply) => {
      const found = await invitationCompany(request.body.token, now());
      if (found === undefined) {
        logSecurityEvent(request, 'invitation_link_invalid', 'failed', { step: 'notice' });
        return sendError(request, reply, 410, { code: 'LINK_INVALID' });
      }
      const details = await readNoticeDetails(found.scope);
      void reply.header('cache-control', 'no-store');
      return staffNotice(registry, found.company, details);
    },
  );
}
