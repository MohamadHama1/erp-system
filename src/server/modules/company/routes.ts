// The company profile's routes (SPEC-company §10). Everything but the logo's image needs
// `company:manage`, which only the Owner holds, and goes through the company scope (TEN-1).
// - Changes run in one transaction with the company's row locked (identity/company-record.ts), and
//   are checked against the company's country as it is inside it.
// - Bank details and the country need a code confirmed in the last 5 minutes (§7, §8, ADM-2), and
//   every Owner is emailed about new bank details.
// - The logo is the request body itself, PNG or JPEG by its bytes, at most 1 MB, 20 an hour per
//   company (§6, §11, INP-5, RATE-1). Any signed-in member can see it.
// Security events name the fields that changed, never their values (LOG-2, §9.3).
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  bankBody,
  companyParams,
  countryBody,
  detailsBody,
  type CompanyProfile,
} from '../../../shared/company/profile.ts';
import { missingForInvoicing } from '../../../shared/company/ready.ts';
import type { CompanyView, LogoSaved } from '../../../shared/company/view.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import type { AppConfig } from '../../config/env.ts';
import { retryOnClash } from '../../db/batches.ts';
import type { FileProblem } from '../../files/images.ts';
import { sendError } from '../../http/errors.ts';
import { noBody, parseBody, type ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import type { Alerts } from '../identity/alerts.ts';
import type { CompanyTransaction } from '../identity/company-record.ts';
import type { RoomForUpload } from '../identity/demo-session.ts';
import { requireRecentReauth } from '../identity/reauth.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { signedIn } from '../identity/tenant.ts';
import type { CompanyDocuments } from './documents.ts';
import { bankChangeEmail } from './emails.ts';
import { checkLogo, maxLogoBytes } from './logo-image.ts';
import { logoFiles } from './logo-files.ts';
import { createPrintLogos } from './logo-print.ts';
import { createProfileStore, type StoredProfile } from './store.ts';

/** Logo uploads per company and hour (§11). */
export const logoUploads = { max: 20, timeWindow: 60 * 60_000 } as const;

/** A per-company limit: the wait in ms when it's reached, otherwise undefined. */
export type CompanyLimit = (companyId: string, at: Date) => Promise<number | undefined>;

export interface CompanyRouteOptions {
  config: AppConfig;
  transaction: CompanyTransaction;
  alerts: Alerts;
  documents: CompanyDocuments;
  /** What other modules keep by the country's rules, moved with the company (§7). */
  onCountryChange: (scope: CompanyScope, country: CountryCode) => Promise<void>;
  /** Counts a logo upload against the company's hourly limit (RATE-1). */
  logoLimit: CompanyLimit;
  /** A demo company takes only a few files (SPEC-website §9.3). */
  roomForUpload: RoomForUpload;
  now: () => Date;
}

/**
 * Every field either country's schema names, and nothing else (INP-1). The company's own country's
 * schema checks the values inside the transaction, once its country is known for certain.
 */
function fieldsOf(...schemas: { in: z.ZodObject }[]) {
  const names = schemas.flatMap((schema) => Object.keys(schema.in.shape));
  return z.strictObject(Object.fromEntries(names.map((name) => [name, z.unknown().optional()])));
}
const detailsFields = fieldsOf(detailsBody.SE, detailsBody.DE);
const bankFieldsBody = fieldsOf(bankBody.SE, bankBody.DE);
/** The logo's version in its address (`?v=`), so a new one isn't taken from the cache. */
const logoQuery = z.strictObject({
  v: z
    .string()
    .regex(/^[0-9a-f]{16}$/)
    .optional(),
});
/** The image itself, from the upload's own parser: `checkLogo` reads it byte by byte. */
const logoBody = z.instanceof(Buffer);

export function registerCompanyRoutes(app: FastifyInstance, options: CompanyRouteOptions): void {
  const { config, transaction, alerts, documents, onCountryChange, logoLimit, roomForUpload, now } =
    options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const store = createProfileStore(createFieldCipher(config.dataKey));
  const files = logoFiles(config.storageDir);
  const printLogoOf = createPrintLogos(store, files);
  const access = 'company:manage';
  const params = companyParams;

  async function viewOf(scope: CompanyScope, stored: StoredProfile, country: 'SE' | 'DE') {
    const { profile, logo } = stored;
    const year = Number(
      new Intl.DateTimeFormat('en', {
        timeZone: getJurisdiction(country).timeZone,
        year: 'numeric',
      }).format(now()),
    );
    const [countryLocked, quoteLocked, invoiceLocked, quote, invoice] = await Promise.all([
      documents.any(scope),
      documents.issued(scope, 'quote'),
      documents.issued(scope, 'invoice'),
      documents.nextNumber(scope, 'quote', profile.quoteNumbering, year),
      documents.nextNumber(scope, 'invoice', profile.invoiceNumbering, year),
    ]);
    return {
      country,
      profile,
      missing: missingForInvoicing(country, profile),
      countryLocked,
      numberingLocked: { quote: quoteLocked, invoice: invoiceLocked },
      nextNumbers: { quote, invoice },
      logo: logo === null ? null : logo.hash.slice(0, 16),
      logoPrints: logo !== null && (await printLogoOf(scope)) !== undefined,
    } satisfies CompanyView;
  }

  /** A changed pattern after the first document of its kind: refused (§5). */
  async function numberingLocked(
    scope: CompanyScope,
    before: CompanyProfile,
    after: Pick<CompanyProfile, 'quoteNumbering' | 'invoiceNumbering'>,
  ): Promise<boolean> {
    for (const kind of ['quote', 'invoice'] as const) {
      const field = kind === 'quote' ? 'quoteNumbering' : 'invoiceNumbering';
      if (before[field] !== after[field] && (await documents.issued(scope, kind))) return true;
    }
    return false;
  }

  routes.get(
    '/api/c/:workspace/company',
    { config: { access }, schema: { params } },
    async (request, reply) => {
      const me = signedIn(request);
      const stored = await store.read(me.company, { name: me.companyName, country: me.country });
      void reply.header('cache-control', 'no-store');
      return viewOf(me.company, stored, me.country);
    },
  );

  routes.put(
    '/api/c/:workspace/company',
    { config: { access }, schema: { params, body: detailsFields } },
    async (request, reply) => {
      const me = signedIn(request);
      const at = now();
      const result = await transaction(me.companyId, async (scope, record) => {
        const details = parseBody(detailsBody[record.country], request.body);
        const before = await store.read(scope, record);
        if (await numberingLocked(scope, before.profile, details)) return 'locked' as const;
        const changed = await store.saveDetails(scope, record, details, at);
        const view = await viewOf(
          scope,
          await store.read(scope, { ...record, name: details.name }),
          record.country,
        );
        return { changed, view };
      });
      if (result === 'locked') return sendError(request, reply, 409, { code: 'NUMBERING_LOCKED' });
      if (result.changed.length > 0) {
        logSecurityEvent(request, 'company_updated', 'succeeded', {
          companyId: me.companyId,
          fields: result.changed.join(','),
        });
      }
      void reply.header('cache-control', 'no-store');
      return result.view;
    },
  );

  routes.put(
    '/api/c/:workspace/company/bank',
    { config: { access }, schema: { params, body: bankFieldsBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const at = now();
      if (!(await requireRecentReauth(request, reply, me, at))) return reply;
      const result = await transaction(me.companyId, async (scope, record) => {
        const bank = parseBody(bankBody[record.country], request.body);
        const changed = await store.saveBank(scope, record, bank, at);
        return {
          changed,
          view: await viewOf(scope, await store.read(scope, record), record.country),
        };
      });
      if (result.changed.length > 0) {
        logSecurityEvent(request, 'company_bank_details_changed', 'succeeded', {
          companyId: me.companyId,
          fields: result.changed.join(','),
        });
        await alerts.toOwners(request, {
          companyId: me.companyId,
          kind: 'bank-details',
          message: (to) =>
            bankChangeEmail(to, {
              actorName: me.name,
              companyName: me.companyName,
              fields: result.changed,
              settingsLink: `${config.appOrigin}/c/${me.workspace}/settings/company`,
              logLink: `${config.appOrigin}/c/${me.workspace}/settings/security-log`,
            }),
        });
      }
      void reply.header('cache-control', 'no-store');
      return result.view;
    },
  );

  routes.put(
    '/api/c/:workspace/company/country',
    { config: { access }, schema: { params, body: countryBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const at = now();
      if (!(await requireRecentReauth(request, reply, me, at))) return reply;
      const { country } = request.body;
      const result = await retryOnClash(() =>
        transaction(me.companyId, async (scope, record) => {
          if (record.country === country) {
            return {
              from: null,
              view: await viewOf(scope, await store.read(scope, record), country),
            };
          }
          if (await documents.any(scope)) return 'locked' as const;
          await store.changeCountry(scope, record, country, at);
          await onCountryChange(scope, country);
          const stored = await store.read(scope, { ...record, country });
          return { from: record.country, view: await viewOf(scope, stored, country) };
        }),
      );
      if (result === 'locked') return sendError(request, reply, 409, { code: 'COUNTRY_LOCKED' });
      if (result.from !== null) {
        logSecurityEvent(request, 'company_country_changed', 'succeeded', {
          companyId: me.companyId,
          from: result.from,
          to: country,
        });
      }
      void reply.header('cache-control', 'no-store');
      return result.view;
    },
  );

  routes.get(
    '/api/c/:workspace/company/logo',
    { config: { access: 'authenticated' }, schema: { params, querystring: logoQuery } },
    async (request, reply) => {
      const me = signedIn(request);
      const { logo } = await store.read(me.company, { name: me.companyName, country: me.country });
      if (logo === null) return sendError(request, reply, 404);
      const etag = `"${logo.hash}"`;
      void reply
        .header('etag', etag)
        .header('cache-control', 'private, no-cache')
        .header('x-content-type-options', 'nosniff');
      if (request.headers['if-none-match'] === etag) return reply.code(304).send();
      const bytes = await files.read(me.companyId, logo.file);
      return reply
        .header('content-disposition', 'inline')
        .type(logo.type === 'png' ? 'image/png' : 'image/jpeg')
        .send(bytes);
    },
  );

  routes.delete(
    '/api/c/:workspace/company/logo',
    { config: { access }, schema: { params, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const at = now();
      const previous = await transaction(me.companyId, (scope, record) =>
        store.setLogo(scope, record, null, at),
      );
      if (previous !== null) {
        await files.remove(me.companyId, previous.file);
        logSecurityEvent(request, 'company_logo_changed', 'succeeded', {
          companyId: me.companyId,
          result: 'removed',
        });
      }
      return reply.code(204).send();
    },
  );

  // The upload has a body parser of its own, for images only, so no other route accepts them.
  void app.register((uploads, _options, done) => {
    uploads.addContentTypeParser(
      ['image/png', 'image/jpeg'],
      { parseAs: 'buffer', bodyLimit: maxLogoBytes },
      (_request, body, parsed) => {
        parsed(null, body);
      },
    );
    // A body over 1 MB is refused before the route runs: log it as a refused logo too.
    uploads.addHook('onError', (request, _reply, error, next) => {
      if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE' && request.identity !== null) {
        logRejected(request, request.identity.companyId, 'size');
      }
      next();
    });
    uploads
      .withTypeProvider<ZodTypeProvider>()
      .put(
        '/api/c/:workspace/company/logo',
        { config: { access }, schema: { params, body: logoBody } },
        async (request, reply) => uploadLogo(request, reply, request.body),
      );
    done();
  });

  function logRejected(request: FastifyRequest, companyId: string, reason: FileProblem) {
    logSecurityEvent(request, 'company_logo_rejected', 'blocked', { companyId, reason });
  }

  async function uploadLogo(request: FastifyRequest, reply: FastifyReply, body: Buffer) {
    const me = signedIn(request);
    const at = now();
    const waitMs = await logoLimit(me.companyId, at);
    if (waitMs !== undefined) {
      logSecurityEvent(request, 'rate_limit_exceeded', 'blocked', {
        companyId: me.companyId,
        limit: 'logo-uploads',
      });
      void reply.header('retry-after', Math.max(1, Math.ceil(waitMs / 1000)));
      return sendError(request, reply, 429);
    }
    const check = checkLogo(body);
    if (!check.ok) {
      logRejected(request, me.companyId, check.problem);
      return sendError(request, reply, 422, { fields: { body: check.problem } });
    }
    if (!(await roomForUpload(request, reply, me, { bytes: body.length, at }))) return reply;
    const file = await files.save(me.companyId, check.type, check.bytes);
    const hash = createHash('sha256').update(check.bytes).digest('hex');
    let previous;
    try {
      previous = await transaction(me.companyId, (scope, record) =>
        store.setLogo(scope, record, { file, type: check.type, hash }, at),
      );
    } catch (error) {
      await files.remove(me.companyId, file);
      throw error;
    }
    // The old file goes once the new one is in place (backups keep it until they age out, DB-5).
    if (previous !== null) await files.remove(me.companyId, previous.file);
    logSecurityEvent(request, 'company_logo_changed', 'succeeded', {
      companyId: me.companyId,
      result: 'replaced',
    });
    const logoPrints = (await printLogoOf(me.company)) !== undefined;
    return { logo: hash.slice(0, 16), logoPrints } satisfies LogoSaved;
  }
}
