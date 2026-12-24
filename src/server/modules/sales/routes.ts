// The routes of quotes (SPEC-sales §14, T42). Invoices' are in invoice-routes.ts, and the PDFs' in
// pdf-routes.ts. Reading needs `sales:read` and changing `sales:write`, which Owners and Managers hold
// (ADM-1). Everything goes through the company scope (TEN-1), so another company's quote answers 404,
// like one that doesn't exist.
// - A search is a POST with its text in the body: it's often a customer's name (LOG-2).
// - Nobody sends a number, a percentage or a date of sending, and the total that comes with "send" is
//   only compared with the server's own (INP-4).
// The global CSRF and Origin checks cover every write (SES-3).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { workspaceParams } from '../../../shared/identity/session.ts';
import { documentParams, type SalesBasis } from '../../../shared/sales/document.ts';
import {
  quoteAnswerBody,
  quoteBody,
  quoteSaveBody,
  quoteSearchBody,
  quoteSendBody,
  type Quote,
  type QuotePage,
} from '../../../shared/sales/quote.ts';
import type { AppConfig } from '../../config/env.ts';
import { noBody, type ZodTypeProvider } from '../../http/validation.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { signedIn } from '../identity/tenant.ts';
import { sellerOf, type SalesSources } from './documents.ts';
import { registerInvoiceRoutes } from './invoice-routes.ts';
import { makePdf, registerPdfRoutes } from './pdf-routes.ts';
import { createDocumentPdfs } from './pdfs.ts';
import { createQuotes, type Written } from './quotes.ts';
import { isProblem, refuse } from './refusals.ts';

export type SalesRouteOptions = Omit<SalesSources, 'cipher'> & {
  config: Pick<AppConfig, 'dataKey' | 'storageDir'>;
  now: () => Date;
};

export function registerSalesRoutes(app: FastifyInstance, options: SalesRouteOptions): void {
  const { config, now, ...rest } = options;
  const cipher = createFieldCipher(config.dataKey);
  const sources = { ...rest, cipher };
  const pdfs = createDocumentPdfs({ cipher, storageDir: config.storageDir });
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const quotes = createQuotes(sources);
  registerInvoiceRoutes(app, { ...sources, pdfs, now });
  registerPdfRoutes(app, { pdfs, now });
  const read = 'sales:read';
  const write = 'sales:write';

  /** The quote as it is now, or what stood in the way of the change. */
  async function answer(
    request: FastifyRequest,
    reply: FastifyReply,
    result: Written,
  ): Promise<Quote | FastifyReply> {
    if (isProblem(result)) return refuse(request, reply, result);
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
    { config: { access: read }, schema: { params: documentParams } },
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
    { config: { access: write }, schema: { params: documentParams, body: quoteSaveBody } },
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
    { config: { access: write }, schema: { params: documentParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const removed = await quotes.remove(me.companyId, request.params.id);
      return isProblem(removed) ? refuse(request, reply, removed) : reply.code(204).send();
    },
  );

  routes.post(
    '/api/c/:workspace/quotes/:id/send',
    { config: { access: write }, schema: { params: documentParams, body: quoteSendBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { updatedAt, total } = request.body;
      const at = now();
      const sent = await quotes.send(me.companyId, me.userId, request.params.id, {
        basedOn: new Date(updatedAt),
        total,
        now: at,
      });
      if (!isProblem(sent)) await makePdf(request, pdfs, { kind: 'quote', id: sent.id, now: at });
      return answer(request, reply, sent);
    },
  );

  routes.post(
    '/api/c/:workspace/quotes/:id/answer',
    { config: { access: write }, schema: { params: documentParams, body: quoteAnswerBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id } = request.params;
      return answer(request, reply, await quotes.answer(me.companyId, id, request.body, now()));
    },
  );

  routes.post(
    '/api/c/:workspace/quotes/:id/copy',
    { config: { access: write }, schema: { params: documentParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const copied = await quotes.copy(me.companyId, me.userId, request.params.id, now());
      return answer(request, reply.code(201), copied);
    },
  );
}
