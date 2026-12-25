// How the routes of quotes and invoices say no (SPEC-sales §14): one answer for each problem, and the
// names of the fields that are missing or can't be printed, never what's in them.
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Unprintable } from '../../../shared/sales/printable.ts';
import { cannotBeChosen } from '../../../shared/tasks/project.ts';
import { sendError } from '../../http/errors.ts';
import type { InvoiceProblem } from './invoices.ts';
import type { PdfProblem } from './pdfs.ts';
import type { QuoteProblem } from './quotes.ts';

type Problem = QuoteProblem | InvoiceProblem | PdfProblem;

const answers: Record<
  Extract<Problem, string>,
  { status: number; code?: string; fields?: Record<string, string> }
> = {
  'not-found': { status: 404 },
  'already-sent': { status: 409, code: 'ALREADY_ISSUED' },
  'already-issued': { status: 409, code: 'ALREADY_ISSUED' },
  'already-invoiced': { status: 409, code: 'ALREADY_INVOICED' },
  'already-cancelled': { status: 409, code: 'ALREADY_CANCELLED' },
  'changed-meanwhile': { status: 409, code: 'CHANGED_MEANWHILE' },
  'customer-deleted': { status: 409, code: 'CUSTOMER_DELETED' },
  'no-such-customer': { status: 422, fields: { 'body.customerId': cannotBeChosen } },
  'no-such-rate': { status: 422, fields: { 'body.lines': cannotBeChosen } },
  'no-such-day': { status: 422, fields: { 'body.paidOn': cannotBeChosen } },
  'confirmation-needed': { status: 422, code: 'CONFIRMATION_NEEDED' },
  // Something is wrong on the server, and trying again won't help.
  'pdf-damaged': { status: 500, code: 'PDF_DAMAGED' },
};

/** The missing fields by name, such as `quote.validUntil` and `company.street`. */
const missingFields = (missing: Record<string, readonly string[]>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(missing).flatMap(([of, fields]) =>
      fields.map((field) => [`${of}.${field}`, 'missing']),
    ),
  );

/** The fields a PDF can't show, such as `company.name` and `document.lines.2.description`. */
const unprintableFields = (unprintable: readonly Unprintable[]): Record<string, string> =>
  Object.fromEntries(
    unprintable.map((found) => {
      const line = 'line' in found ? `lines.${String(found.line)}.` : '';
      return [`${found.on}.${line}${found.field}`, 'unprintable'];
    }),
  );

/** Whether a write was refused, rather than done. */
export const isProblem = <P extends Problem>(result: { id: string } | P): result is P =>
  typeof result === 'string' || !Object.hasOwn(result, 'id');

export function refuse(request: FastifyRequest, reply: FastifyReply, problem: Problem) {
  if (typeof problem === 'object') {
    const fields = {
      ...missingFields({ ...problem.missing }),
      ...unprintableFields(problem.unprintable),
    };
    return sendError(request, reply, 422, { code: 'NOT_READY', fields });
  }
  const { status, ...extra } = answers[problem];
  return sendError(request, reply, status, extra);
}
