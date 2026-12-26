// The routes of invoices (SPEC-sales §14, T43, T45). Reading needs `sales:read` and changing `sales:write`,
// which Owners and Managers hold (ADM-1). Another company's invoice answers 404 (TEN-1).
// - Nobody sends a number, an issue date, a percentage or a total. The fingerprint and the
//   confirmation that come with "issue" are only compared with the server's own (INP-4).
// - Issuing, paying and cancelling go in the security log: who and when, with no amount and no name
//   (LOG-1, LOG-2).
// - Cancelling is for Owners only, with a code confirmed in the last five minutes (ADM-2).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { workspaceParams } from '../../../shared/identity/session.ts';
import { documentParams } from '../../../shared/sales/document.ts';
import {
  invoiceBody,
  invoiceCancelBody,
  invoiceIssueBody,
  invoicePaymentBody,
  invoiceSaveBody,
  invoiceSearchBody,
  type Invoice,
  type InvoicePage,
  type InvoiceReview,
} from '../../../shared/sales/invoice.ts';
import { noBody, type ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { requireRecentReauth } from '../identity/reauth.ts';
import { signedIn } from '../identity/tenant.ts';
import { createCancellations } from './cancel.ts';
import { sellerOf, type SalesSources } from './documents.ts';
import { createInvoices, type InvoiceWritten } from './invoices.ts';
import { createPayments } from './payments.ts';
import { makePdf } from './pdf-routes.ts';
import type { DocumentPdfs } from './pdfs.ts';
import { isProblem, refuse } from './refusals.ts';

/** What the security log calls a payment, or for a cancellation the money going back. */
const paymentEvents = {
  invoice: { entered: 'invoice_paid', undone: 'invoice_unpaid' },
  cancellation: { entered: 'invoice_repaid', undone: 'invoice_repayment_undone' },
} as const;

export function registerInvoiceRoutes(
  app: FastifyInstance,
  { now, pdfs, ...sources }: SalesSources & { pdfs: DocumentPdfs; now: () => Date },
): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const invoices = createInvoices(sources);
  const payments = createPayments(sources);
  const cancellations = createCancellations(sources);
  const read = 'sales:read';
  const write = 'sales:write';

  /** The invoice as it is now, or what stood in the way of the change. */
  async function answer(
    request: FastifyRequest,
    reply: FastifyReply,
    result: InvoiceWritten,
  ): Promise<Invoice | FastifyReply> {
    if (isProblem(result)) return refuse(request, reply, result);
    const me = signedIn(request);
    const invoice = await invoices.one(me.company, sellerOf(me), result.id, now());
    if (invoice === undefined) return refuse(request, reply, 'not-found');
    void reply.header('cache-control', 'no-store');
    return invoice;
  }

  routes.post(
    '/api/c/:workspace/invoices/search',
    { config: { access: read }, schema: { params: workspaceParams, body: invoiceSearchBody } },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      const page = await invoices.search(me.company, sellerOf(me), request.body, now());
      return page satisfies InvoicePage;
    },
  );

  routes.get(
    '/api/c/:workspace/invoices/:id',
    { config: { access: read }, schema: { params: documentParams } },
    (request, reply) => answer(request, reply, { id: request.params.id }),
  );

  routes.get(
    '/api/c/:workspace/invoices/:id/review',
    { config: { access: read }, schema: { params: documentParams } },
    async (request, reply) => {
      const me = signedIn(request);
      const review = await invoices.review(me.company, sellerOf(me), request.params.id, now());
      if (typeof review === 'string') return refuse(request, reply, review);
      void reply.header('cache-control', 'no-store');
      return review satisfies InvoiceReview;
    },
  );

  routes.post(
    '/api/c/:workspace/invoices',
    { config: { access: write }, schema: { params: workspaceParams, body: invoiceBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const created = await invoices.create(me.companyId, me.userId, request.body, now());
      return answer(request, reply.code(201), created);
    },
  );

  routes.put(
    '/api/c/:workspace/invoices/:id',
    { config: { access: write }, schema: { params: documentParams, body: invoiceSaveBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { updatedAt, ...details } = request.body;
      const saved = await invoices.save(me.companyId, request.params.id, details, {
        basedOn: new Date(updatedAt),
        now: now(),
      });
      return answer(request, reply, saved);
    },
  );

  routes.delete(
    '/api/c/:workspace/invoices/:id',
    { config: { access: write }, schema: { params: documentParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const removed = await invoices.remove(me.companyId, request.params.id);
      return isProblem(removed) ? refuse(request, reply, removed) : reply.code(204).send();
    },
  );

  routes.post(
    '/api/c/:workspace/invoices/:id/issue',
    { config: { access: write }, schema: { params: documentParams, body: invoiceIssueBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { updatedAt, printed, confirmed } = request.body;
      const at = now();
      const issued = await invoices.issue(me.companyId, me.userId, request.params.id, {
        basedOn: new Date(updatedAt),
        printed,
        confirmed,
        now: at,
      });
      if (!isProblem(issued)) {
        logSecurityEvent(request, 'invoice_issued', 'succeeded', { documentId: issued.id });
        await makePdf(request, pdfs, { kind: 'invoice', id: issued.id, now: at });
      }
      return answer(request, reply, issued);
    },
  );

  routes.post(
    '/api/c/:workspace/invoices/:id/payment',
    { config: { access: write }, schema: { params: documentParams, body: invoicePaymentBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { paidOn, updatedAt } = request.body;
      const paid = await payments.enter(me.companyId, me.userId, request.params.id, {
        paidOn,
        basedOn: new Date(updatedAt),
        now: now(),
      });
      if (isProblem(paid)) return refuse(request, reply, paid);
      const event = paymentEvents[paid.kind][paidOn === null ? 'undone' : 'entered'];
      logSecurityEvent(request, event, 'succeeded', { documentId: paid.id });
      return answer(request, reply, paid);
    },
  );

  routes.post(
    '/api/c/:workspace/invoices/:id/cancel',
    {
      config: { access: 'invoices:cancel' },
      schema: { params: documentParams, body: invoiceCancelBody },
    },
    async (request, reply) => {
      const me = signedIn(request);
      const at = now();
      if (!(await requireRecentReauth(request, reply, me, at))) return reply;
      const { id } = request.params;
      const cancelled = await cancellations.cancel(me.companyId, me.userId, id, {
        basedOn: new Date(request.body.updatedAt),
        now: at,
      });
      if (!isProblem(cancelled)) {
        logSecurityEvent(request, 'invoice_cancelled', 'succeeded', { documentId: id });
        await makePdf(request, pdfs, { kind: 'invoice', id: cancelled.id, now: at });
      }
      return answer(request, reply.code(201), cancelled);
    },
  );

  routes.post(
    '/api/c/:workspace/invoices/:id/copy',
    { config: { access: write }, schema: { params: documentParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const copied = await invoices.copy(me.companyId, me.userId, request.params.id, now());
      return answer(request, reply.code(201), copied);
    },
  );

  routes.post(
    '/api/c/:workspace/quotes/:id/invoice',
    { config: { access: write }, schema: { params: documentParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const made = await invoices.fromQuote(me.companyId, me.userId, request.params.id, now());
      return answer(request, reply.code(201), made);
    },
  );
}
