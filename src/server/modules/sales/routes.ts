// The routes of quotes (SPEC-sales §14, T42). Reading needs `sales:read` and changing `sales:write`,
// which Owners and Managers hold (ADM-1). Everything goes through the company scope (TEN-1), so
// another company's quote answers 404, like one that doesn't exist.
// - A search is a POST with its text in the body: it's often a customer's name (LOG-2).
// - Nobody sends a number, a percentage or a date of sending, and the total that comes with "send" is
//   only compared with the server's own (INP-4).
// The global CSRF and Origin checks cover every write (SES-3).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { workspaceParams } from '../../../shared/identity/session.ts';
import {
  quoteAnswerBody,
  quoteBody,
  quoteParams,
  quoteSaveBody,
  quoteSearchBody,
  quoteSendBody,
  type Quote,
  type QuotePage,
  type SalesBasis,
} from '../../../shared/sales/quote.ts';
import { cannotBeChosen } from '../../../shared/tasks/project.ts';
import type { AppConfig } from '../../config/env.ts';
import { sendError } from '../../http/errors.ts';
import { noBody, type ZodTypeProvider } from '../../http/validation.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { signedIn, type RequestIdentity } from '../identity/tenant.ts';
import { createQuotes, type QuoteProblem, type QuoteSources, type Seller } from './quotes.ts';

export type SalesRouteOptions = Omit<QuoteSources, 'cipher'> & {
  config: Pick<AppConfig, 'dataKey'>;
  now: () => Date;
};

const problems: Record<
  Extract<QuoteProblem, string>,
  { status: number; code?: string; fields?: Record<string, string> }
> = {
  'not-found': { status: 404 },
  'already-sent': { status: 409, code: 'ALREADY_ISSUED' },
  'changed-meanwhile': { status: 409, code: 'CHANGED_MEANWHILE' },
  'customer-deleted': { status: 409, code: 'CUSTOMER_DELETED' },
  'no-such-customer': { status: 422, fields: { 'body.customerId': cannotBeChosen } },
  'no-such-rate': { status: 422, fields: { 'body.lines': cannotBeChosen } },
};

/** The missing fields by name, such as `quote.validUntil` and `company.street`. */
function missingFields({ quote, company }: Quote['missing']): Record<string, string> {
  const names = [
    ...quote.map((gap) => `quote.${gap}`),
    ...company.map((field) => `company.${field}`),
  ];
  return Object.fromEntries(names.map((name) => [name, 'missing']));
}

const sellerOf = (me: RequestIdentity): Seller => ({ name: me.companyName, country: me.country });

export function registerSalesRoutes(app: FastifyInstance, options: SalesRouteOptions): void {
  const { config, now, ...sources } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const quotes = createQuotes({ ...sources, cipher: createFieldCipher(config.dataKey) });
  const read = 'sales:read';
  const write = 'sales:write';

  function refuse(request: FastifyRequest, reply: FastifyReply, problem: QuoteProblem) {
    if (typeof problem === 'object') {
      const fields = missingFields(problem.missing);
      return sendError(request, reply, 422, { code: 'NOT_READY', fields });
    }
    const { status, ...extra } = problems[problem];
    return sendError(request, reply, status, extra);
  }

  /** The quote as it is now, or what stood in the way of the change. */
  async function answer(
    request: FastifyRequest,
    reply: FastifyReply,
    result: { id: string } | QuoteProblem,
  ): Promise<Quote | FastifyReply> {
    if (typeof result === 'string' || 'missing' in result) return refuse(request, reply, result);
    const me = signedIn(request);
    const quote = await quotes.one(me.company, sellerOf(me), result.id, now());
    if (quote === undefined) return refuse(request, reply, 'not-found');
    void reply.header('cache-control', 'no-store');
    return quote;
  }

  routes.post(
    '/api/c/:workspace/quotes/search',
    { config: { access: read }, schema: { params: workspaceParams, body: quoteSearchBody } },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      const page = await quotes.search(me.company, sellerOf(me), request.body, now());
      return page satisfies QuotePage;
    },
  );

  routes.get(
    '/api/c/:workspace/quotes/basis',
    { config: { access: read }, schema: { params: workspaceParams } },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      return (await quotes.basis(me.company, sellerOf(me), now())) satisfies SalesBasis;
    },
  );

  routes.get(
    '/api/c/:workspace/quotes/:id',
    { config: { access: read }, schema: { params: quoteParams } },
    (request, reply) => answer(request, reply, { id: request.params.id }),
  );

  routes.post(
    '/api/c/:workspace/quotes',
    { config: { access: write }, schema: { params: workspaceParams, body: quoteBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const created = await quotes.create(me.companyId, me.userId, request.body, now());
      return answer(request, reply.code(201), created);
    },
  );

  routes.put(
    '/api/c/:workspace/quotes/:id',
    { config: { access: write }, schema: { params: quoteParams, body: quoteSaveBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { updatedAt, ...details } = request.body;
      const saved = await quotes.save(me.companyId, request.params.id, details, {
        basedOn: new Date(updatedAt),
        now: now(),
      });
      return answer(request, reply, saved);
    },
  );

  routes.delete(
    '/api/c/:workspace/quotes/:id',
    { config: { access: write }, schema: { params: quoteParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const removed = await quotes.remove(me.companyId, request.params.id);
      if (typeof removed === 'string' || 'missing' in removed) {
        return refuse(request, reply, removed);
      }
      return reply.code(204).send();
    },
  );

  routes.post(
    '/api/c/:workspace/quotes/:id/send',
    { config: { access: write }, schema: { params: quoteParams, body: quoteSendBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { updatedAt, total } = request.body;
      const sent = await quotes.send(me.companyId, me.userId, request.params.id, {
        basedOn: new Date(updatedAt),
        total,
        now: now(),
      });
      return answer(request, reply, sent);
    },
  );

  routes.post(
    '/api/c/:workspace/quotes/:id/answer',
    { config: { access: write }, schema: { params: quoteParams, body: quoteAnswerBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id } = request.params;
      return answer(request, reply, await quotes.answer(me.companyId, id, request.body, now()));
    },
  );

  routes.post(
    '/api/c/:workspace/quotes/:id/copy',
    { config: { access: write }, schema: { params: quoteParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const copied = await quotes.copy(me.companyId, me.userId, request.params.id, now());
      return answer(request, reply.code(201), copied);
    },
  );
}
