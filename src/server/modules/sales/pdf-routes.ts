// The PDFs' two routes (SPEC-sales §9, §14, §17, T44), and making one right after a document goes out.
// Reading needs `sales:read` (ADM-1), and another company's document answers 404 (TEN-1), like a
// draft, which has no PDF.
// - It's a download, never shown in the page: `attachment`, `nosniff` and `no-store` (INP-5).
// - A file that isn't what was made is refused, and goes in the security log.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { documentParams } from '../../../shared/sales/document.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { signedIn } from '../identity/tenant.ts';
import type { DocumentKind, DocumentPdfs } from './pdfs.ts';
import { refuse } from './refusals.ts';

export function registerPdfRoutes(
  app: FastifyInstance,
  { pdfs, now }: { pdfs: DocumentPdfs; now: () => Date },
): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  for (const [folder, kind] of [
    ['quotes', 'quote'],
    ['invoices', 'invoice'],
  ] as const) {
    routes.get(
      `/api/c/:workspace/${folder}/:id/pdf`,
      { config: { access: 'sales:read' }, schema: { params: documentParams } },
      async (request, reply) => {
        const { id } = request.params;
        const pdf = await pdfs.open(signedIn(request).company, kind, id, now());
        if (typeof pdf === 'string') {
          if (pdf === 'pdf-damaged') {
            logSecurityEvent(request, 'document_file_refused', 'blocked', { documentId: id });
          }
          return refuse(request, reply, pdf);
        }
        return reply
          .header('content-disposition', `attachment; filename="${pdf.name}"`)
          .header('cache-control', 'no-store')
          .header('x-content-type-options', 'nosniff')
          .type('application/pdf')
          .send(pdf.bytes);
      },
    );
  }
}

/**
 * Makes the PDF of a document that just went out. It's out whether this works or not: when it
 * doesn't, that's logged, and the PDF is made when it's first opened.
 */
export async function makePdf(
  request: FastifyRequest,
  pdfs: DocumentPdfs,
  { kind, id, now }: { kind: DocumentKind; id: string; now: Date },
): Promise<void> {
  try {
    await pdfs.open(signedIn(request).company, kind, id, now);
  } catch (error) {
    request.log.error({ err: error, documentId: id }, `the PDF of this ${kind} wasn’t made`);
  }
}
