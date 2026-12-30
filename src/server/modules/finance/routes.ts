// The routes of finance (SPEC-finance §12): the expenses (T50), and the monthly overview (T51).
// - Reading needs `expenses:read` and changing `expenses:write`, which an Employee has for their own;
//   deciding needs `expenses:approve` (ADM-1). What the asker may do with one expense is checked in
//   the module: 404 for one out of their reach, 403 for what isn't theirs to do, which goes in the
//   security log, and 409 `EXPENSE_LOCKED` for what its status doesn't allow.
// - The receipt is the request body itself, a JPEG or a PDF by its bytes, at most 5 MB, 20 an hour
//   per person and 2 GB per company (§7, INP-5, RATE-1).
// - A photo is shown and a PDF only downloaded, both with a policy that allows nothing in them.
// - Addresses hold IDs, codes and times only. The search is a POST (LOG-2). The security log says who
//   decided about which expense, by its ID, with no amount and no name.
// - The overview needs `finance:read`, which an Employee doesn't have. It answers with sums alone.
// Everything goes through the company scope (TEN-1), and the global CSRF and Origin checks cover the
// writes (SES-3).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  cancelBody,
  expenseBody,
  expenseSaveBody,
  expenseSearchBody,
  maxReceiptBytes,
  rejectBody,
  repaymentBody,
  versionBody,
  type Expense,
  type ExpenseBasis,
  type ExpensePage,
} from '../../../shared/finance/expense.ts';
import { overviewQuery, type Overview } from '../../../shared/finance/overview.ts';
import { workspaceParams } from '../../../shared/identity/session.ts';
import { documentParams } from '../../../shared/sales/document.ts';
import type { SecurityEvent } from '../../../shared/security-events.ts';
import type { AppConfig } from '../../config/env.ts';
import type { FileProblem } from '../../files/images.ts';
import { sendError } from '../../http/errors.ts';
import { noBody, type ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { todayAt } from '../company/today.ts';
import type { RoomForUpload } from '../identity/demo-session.ts';
import { signedIn } from '../identity/tenant.ts';
import { createDecisions, type Decision } from './decide.ts';
import {
  createExpenses,
  isRefused,
  type ExpenseRefusal,
  type ExpenseResult,
  type ExpenseSources,
} from './expenses.ts';
import { createExpenseList } from './list.ts';
import { readOverview } from './overview.ts';
import { checkReceipt, createReceipts } from './receipts.ts';

/** Receipt uploads per person and hour (§7). */
export const receiptUploads = { max: 20, timeWindow: 60 * 60_000 } as const;

export type ExpenseRouteOptions = Omit<ExpenseSources, 'receipts'> & {
  config: AppConfig;
  /** Counts an upload against the person's hourly limit: the wait in ms when it's reached. */
  uploadLimit: (userId: string, at: Date) => Promise<number | undefined>;
  /** A demo company takes only a few files (SPEC-website §9.3). */
  roomForUpload: RoomForUpload;
  now: () => Date;
};

const decided: Record<Decision['action'], SecurityEvent> = {
  approve: 'expense_approved',
  reject: 'expense_rejected',
  cancel: 'expense_cancelled',
  repay: 'expense_repaid',
  undoRepayment: 'expense_repayment_undone',
};

/** The file itself, from the upload's own parser: `checkReceipt` reads it byte by byte. */
const receiptBody = z.instanceof(Buffer);
/** Nothing in a receipt may load, run or be framed, whatever a browser makes of it. */
const receiptPolicy = "default-src 'none'; frame-ancestors 'none'; sandbox";

function refuse(request: FastifyRequest, reply: FastifyReply, problem: ExpenseRefusal) {
  if (typeof problem === 'object') {
    return sendError(request, reply, 422, { fields: { [`body.${problem.field}`]: problem.code } });
  }
  switch (problem) {
    case 'not-found':
      return sendError(request, reply, 404);
    case 'forbidden':
      logSecurityEvent(request, 'access_denied', 'blocked', { reason: 'expense-not-theirs' });
      return sendError(request, reply, 403);
    case 'locked':
      return sendError(request, reply, 409, { code: 'EXPENSE_LOCKED' });
    case 'changed-meanwhile':
      return sendError(request, reply, 409, { code: 'CHANGED_MEANWHILE' });
    case 'receipts-full':
      return sendError(request, reply, 409, { code: 'RECEIPTS_FULL' });
    case 'receipt-damaged':
      return sendError(request, reply, 500, { code: 'RECEIPT_DAMAGED' });
    case 'no-such-receipt':
      return sendError(request, reply, 422, { fields: { 'body.receiptFrom': 'not-found' } });
    case 'no-such-day':
      return sendError(request, reply, 422, { fields: { 'body.repaidOn': 'range' } });
  }
}

export function registerExpenseRoutes(app: FastifyInstance, options: ExpenseRouteOptions): void {
  const { config, uploadLimit, roomForUpload, now, names, transaction } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const receipts = createReceipts({
    cipher: createFieldCipher(config.dataKey),
    storageDir: config.storageDir,
  });
  const expenses = createExpenses({ names, transaction, receipts });
  const decisions = createDecisions(expenses);
  const list = createExpenseList(names);
  const [read, write, approve] = ['expenses:read', 'expenses:write', 'expenses:approve'] as const;
  const params = documentParams;

  /** The expense as it is now for whoever asked, or what stood in the way. */
  async function answer(
    request: FastifyRequest,
    reply: FastifyReply,
    result: ExpenseResult,
  ): Promise<Expense | FastifyReply> {
    if (isRefused(result)) return refuse(request, reply, result);
    const me = signedIn(request);
    const found = await expenses.one(me.company, me, result.row.id);
    if (found === undefined) return refuse(request, reply, 'not-found');
    void reply.header('cache-control', 'no-store');
    return found;
  }

  /** Someone entered one that needs nobody else's approval (§4): that's an approval as well. */
  function logApproved(request: FastifyRequest, result: ExpenseResult): void {
    if (isRefused(result) || result.row.status !== 'approved') return;
    logSecurityEvent(request, 'expense_approved', 'succeeded', { expenseId: result.row.id });
  }

  routes.post(
    '/api/c/:workspace/expenses/search',
    { config: { access: read }, schema: { params: workspaceParams, body: expenseSearchBody } },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      return (await list.search(me.company, me, request.body)) satisfies ExpensePage;
    },
  );

  routes.get(
    '/api/c/:workspace/expenses/basis',
    { config: { access: write }, schema: { params: workspaceParams } },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      const today = todayAt(me.country, now());
      return (await expenses.basis(me.company, me, today)) satisfies ExpenseBasis;
    },
  );

  routes.get(
    '/api/c/:workspace/expenses/:id',
    { config: { access: read }, schema: { params } },
    async (request, reply) => {
      const me = signedIn(request);
      const found = await expenses.one(me.company, me, request.params.id);
      if (found === undefined) return sendError(request, reply, 404);
      void reply.header('cache-control', 'no-store');
      return found;
    },
  );

  routes.post(
    '/api/c/:workspace/expenses',
    { config: { access: write }, schema: { params: workspaceParams, body: expenseBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const created = await expenses.create(me.company, request.body, { by: me, now: now() });
      logApproved(request, created);
      return answer(request, isRefused(created) ? reply : reply.code(201), created);
    },
  );

  routes.put(
    '/api/c/:workspace/expenses/:id',
    { config: { access: write }, schema: { params, body: expenseSaveBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { updatedAt, ...details } = request.body;
      const change = { by: me, basedOn: new Date(updatedAt), now: now() };
      const saved = await expenses.save(me.companyId, request.params.id, details, change);
      logApproved(request, saved);
      return answer(request, reply, saved);
    },
  );

  routes.delete(
    '/api/c/:workspace/expenses/:id',
    { config: { access: write }, schema: { params, querystring: versionBody, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const change = { by: me, basedOn: new Date(request.query.updatedAt), now: now() };
      const removed = await expenses.remove(me.companyId, request.params.id, change);
      return isRefused(removed) ? refuse(request, reply, removed) : reply.code(204).send();
    },
  );

  async function decideAs(
    request: FastifyRequest,
    reply: FastifyReply,
    { id, updatedAt, decision }: { id: string; updatedAt: string; decision: Decision },
  ) {
    const me = signedIn(request);
    const change = { by: me, basedOn: new Date(updatedAt), now: now() };
    const result = await decisions.decide(me.companyId, id, decision, change);
    if (!isRefused(result)) {
      logSecurityEvent(request, decided[decision.action], 'succeeded', { expenseId: id });
    }
    return answer(request, reply, result);
  }

  routes.post(
    '/api/c/:workspace/expenses/:id/approve',
    { config: { access: approve }, schema: { params, body: versionBody } },
    (request, reply) => {
      const { updatedAt } = request.body;
      const { id } = request.params;
      return decideAs(request, reply, { id, updatedAt, decision: { action: 'approve' } });
    },
  );

  routes.post(
    '/api/c/:workspace/expenses/:id/reject',
    { config: { access: approve }, schema: { params, body: rejectBody } },
    (request, reply) => {
      const { updatedAt, reason } = request.body;
      const { id } = request.params;
      return decideAs(request, reply, { id, updatedAt, decision: { action: 'reject', reason } });
    },
  );

  routes.post(
    '/api/c/:workspace/expenses/:id/cancel',
    { config: { access: approve }, schema: { params, body: cancelBody } },
    (request, reply) => {
      const { updatedAt, reason } = request.body;
      const { id } = request.params;
      return decideAs(request, reply, { id, updatedAt, decision: { action: 'cancel', reason } });
    },
  );

  routes.put(
    '/api/c/:workspace/expenses/:id/repayment',
    { config: { access: approve }, schema: { params, body: repaymentBody } },
    (request, reply) => {
      const { updatedAt, repaidOn } = request.body;
      const { id } = request.params;
      return decideAs(request, reply, { id, updatedAt, decision: { action: 'repay', repaidOn } });
    },
  );

  routes.delete(
    '/api/c/:workspace/expenses/:id/repayment',
    { config: { access: approve }, schema: { params, querystring: versionBody, body: noBody } },
    (request, reply) => {
      const { updatedAt } = request.query;
      const { id } = request.params;
      return decideAs(request, reply, { id, updatedAt, decision: { action: 'undoRepayment' } });
    },
  );

  routes.get(
    '/api/c/:workspace/expenses/:id/receipt',
    { config: { access: read }, schema: { params } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id } = request.params;
      const found = await expenses.receiptOf(me.company, me, id);
      if (typeof found === 'string') {
        if (found === 'receipt-damaged') {
          logSecurityEvent(request, 'document_file_refused', 'blocked', { expenseId: id });
        }
        return refuse(request, reply, found);
      }
      const { receipt, spentOn } = found;
      // Never the name it had on someone's phone or computer.
      const isPdf = receipt.type === 'pdf';
      const disposition = isPdf
        ? `attachment; filename="receipt-${spentOn}.pdf"`
        : `inline; filename="receipt-${spentOn}.jpg"`;
      return reply
        .header('content-disposition', disposition)
        .header('content-security-policy', receiptPolicy)
        .header('cache-control', 'no-store')
        .header('x-content-type-options', 'nosniff')
        .type(isPdf ? 'application/pdf' : 'image/jpeg')
        .send(receipt.bytes);
    },
  );

  routes.delete(
    '/api/c/:workspace/expenses/:id/receipt',
    { config: { access: write }, schema: { params, querystring: versionBody, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const change = { by: me, basedOn: new Date(request.query.updatedAt), now: now() };
      return answer(
        request,
        reply,
        await expenses.setReceipt(me.companyId, request.params.id, null, change),
      );
    },
  );

  routes.get(
    '/api/c/:workspace/finance/overview',
    {
      config: { access: 'finance:read' },
      schema: { params: workspaceParams, querystring: overviewQuery },
    },
    async (request, reply) => {
      const me = signedIn(request);
      const { year } = request.query;
      void reply.header('cache-control', 'no-store');
      const today = todayAt(me.country, now());
      return (await readOverview(me.company, { year, today })) satisfies Overview;
    },
  );

  const logRejected = (request: FastifyRequest, reason: FileProblem) => {
    logSecurityEvent(request, 'receipt_rejected', 'blocked', { reason });
  };

  // The upload has a body parser of its own, for these two types only, so no other route accepts them.
  void app.register((uploads, _options, done) => {
    uploads.addContentTypeParser(
      ['image/jpeg', 'application/pdf'],
      { parseAs: 'buffer', bodyLimit: maxReceiptBytes },
      (_request, body, parsed) => {
        parsed(null, body);
      },
    );
    // A body over 5 MB is refused before the route runs: log it as a refused receipt too.
    uploads.addHook('onError', (request, _reply, error, next) => {
      if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE' && request.identity !== null) {
        logRejected(request, 'size');
      }
      next();
    });
    uploads.withTypeProvider<ZodTypeProvider>().put(
      '/api/c/:workspace/expenses/:id/receipt',
      {
        config: { access: write },
        schema: { params, querystring: versionBody, body: receiptBody },
      },
      async (request, reply) => {
        const me = signedIn(request);
        const at = now();
        const waitMs = await uploadLimit(me.userId, at);
        if (waitMs !== undefined) {
          logSecurityEvent(request, 'rate_limit_exceeded', 'blocked', { limit: 'receipts' });
          void reply.header('retry-after', Math.max(1, Math.ceil(waitMs / 1000)));
          return sendError(request, reply, 429);
        }
        const check = checkReceipt(request.body);
        if (!check.ok) {
          logRejected(request, check.problem);
          return sendError(request, reply, 422, { fields: { body: check.problem } });
        }
        const bytesSent = request.body.length;
        if (!(await roomForUpload(request, reply, me, { bytes: bytesSent, at }))) return reply;
        const change = { by: me, basedOn: new Date(request.query.updatedAt), now: at };
        const { type, bytes } = check;
        const { id } = request.params;
        return answer(
          request,
          reply,
          await expenses.setReceipt(me.companyId, id, { type, bytes }, change),
        );
      },
    );
    done();
  });
}
