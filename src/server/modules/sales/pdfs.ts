// The PDF of a quote that was sent or an invoice that was issued (SPEC-sales §9, §17, T44).
// - It's made once, from the copy the document keeps, and never again. Right after it goes out, or the
//   first time someone opens it when that failed.
// - On disk it's encrypted (DB-3) and bound to its document, under a random name in
//   uploads/sales/<company>/. The row holds the name and the SHA-256 of what's in it, and an issued
//   invoice's row lets neither change (migration 0023).
// - A file that's gone, was changed, or belongs to another document is refused, and never replaced
//   without anyone noticing.
// - The logo is the company's own of that moment: the copy doesn't hold it.
import { createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { CountryCode, IsoDate } from '../../../shared/jurisdiction/types.ts';
import type { PrintedPayee, PrintedSeller } from '../../../shared/sales/printed.ts';
import { invoicePrintout, quotePrintout, type Printout } from '../../../shared/sales/printout.ts';
import { documentWords } from '../../../shared/sales/document-text.ts';
import { invoices, quotes } from '../../db/schema/index.ts';
import { companyFiles, isMissing } from '../../files/company-files.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import { logoFiles } from '../company/logo-files.ts';
import { createPrintLogos } from '../company/logo-print.ts';
import { createProfileStore } from '../company/store.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { keptCancels, keptContent, openSeller } from './documents.ts';
import { linesOf as linesOfInvoice } from './invoices.ts';
import { documentPdf } from './pdf/document-pdf.ts';
import { linesOf as linesOfQuote } from './quotes.ts';

export type DocumentKind = 'quote' | 'invoice';

export interface DocumentPdf {
  readonly bytes: Buffer;
  /** What it's called when it's downloaded: the document's word and number, and nobody's name. */
  readonly name: string;
}

/** Why there's no PDF: a draft or another company's document, or a file that isn't what was made. */
export type PdfProblem = 'not-found' | 'pdf-damaged';

export type DocumentPdfs = ReturnType<typeof createDocumentPdfs>;

/**
 * A document's number, or its word, as part of a file's name. A number's pattern allows `/`, and
 * "Cancellation invoice" has a space.
 */
const inName = (text: string) => text.replace(/[^A-Za-z0-9._-]/g, '-');

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export function createDocumentPdfs({
  cipher,
  storageDir,
}: {
  cipher: FieldCipher;
  storageDir: string;
}) {
  const files = companyFiles(storageDir, { folder: 'sales', extensions: ['enc'] });
  const logoOf = createPrintLogos(createProfileStore(cipher), logoFiles(storageDir));

  /** The document's row, and how to print the copy it keeps. */
  async function find(scope: CompanyScope, kind: DocumentKind, id: string) {
    if (kind === 'quote') {
      const [row] = await scope.select().from(quotes).where(eq(quotes.id, id));
      if (row === undefined) return undefined;
      const word = documentWords[row.language].quote;
      const print = async (): Promise<Printout> => {
        const seller = openSeller<PrintedSeller>(cipher, row);
        const kept = keptContent(row, await linesOfQuote(scope, id));
        const days = { sentOn: row.datedOn as IsoDate, validUntil: row.validUntil as IsoDate };
        return quotePrintout({ ...row, ...kept, ...days, seller }, countryOf(seller));
      };
      return { row, word, print };
    }
    const [row] = await scope.select().from(invoices).where(eq(invoices.id, id));
    if (row === undefined) return undefined;
    const cancels = keptCancels(row);
    const words = documentWords[row.language];
    const word = cancels === null ? words.invoice : words.cancellation;
    const print = async (): Promise<Printout> => {
      const seller = openSeller<PrintedPayee>(cipher, row);
      const kept = keptContent(row, await linesOfInvoice(scope, id));
      const days = {
        issuedOn: row.datedOn as IsoDate,
        dueOn: row.dueOn as IsoDate | null,
        supplyFrom: row.supplyFrom as IsoDate,
        supplyTo: row.supplyTo as IsoDate,
      };
      const printed = { ...row, ...kept, ...days, seller };
      return invoicePrintout(
        { ...printed, cancels: cancels && { id: row.cancelsInvoiceId, ...cancels } },
        countryOf(seller),
      );
    };
    return { row, word, print };
  }

  /** Writes down whose file it is, unless someone else was first. */
  async function claim(
    scope: CompanyScope,
    kind: DocumentKind,
    id: string,
    file: { pdfFile: string; pdfSha256: string },
  ): Promise<boolean> {
    const [result] =
      kind === 'quote'
        ? await scope
            .update(quotes)
            .set(file)
            .where(and(eq(quotes.id, id), isNull(quotes.pdfFile)))
        : await scope
            .update(invoices)
            .set(file)
            .where(and(eq(invoices.id, id), isNull(invoices.pdfFile)));
    return result.affectedRows === 1;
  }

  /** The PDF as it was made, or undefined when the file on disk isn't it any more. */
  async function stored(
    whose: { companyId: string; kind: DocumentKind; documentId: string },
    { pdfFile, pdfSha256 }: { pdfFile: string; pdfSha256: string | null },
  ): Promise<Buffer | undefined> {
    let sealed: Buffer;
    try {
      sealed = await files.read(whose.companyId, pdfFile);
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
    try {
      const bytes = cipher.decryptFile(sealed, whose);
      return sha256(bytes) === pdfSha256 ? bytes : undefined;
    } catch {
      return undefined;
    }
  }

  async function open(
    scope: CompanyScope,
    kind: DocumentKind,
    id: string,
    now: Date,
  ): Promise<DocumentPdf | PdfProblem> {
    const found = await find(scope, kind, id);
    if (found === undefined || found.row.number === null) return 'not-found';
    const { row, word, print } = found;
    const { companyId } = scope;
    const name = `${inName(word)}-${inName(found.row.number)}.pdf`;
    const whose = { companyId, kind, documentId: id };
    if (row.pdfFile !== null) {
      const bytes = await stored(whose, { pdfFile: row.pdfFile, pdfSha256: row.pdfSha256 });
      return bytes === undefined ? 'pdf-damaged' : { bytes, name };
    }

    const printout = await print();
    const bytes = await documentPdf({ printout, logo: await logoOf(scope), madeAt: now });
    const pdfFile = await files.save(companyId, 'enc', cipher.encryptFile(bytes, whose));
    // When this throws, the row may point to the file all the same, and an issued invoice's row can't
    // be put right. So the file stays, and the nightly sweep deletes it if nothing points to it.
    if (await claim(scope, kind, id, { pdfFile, pdfSha256: sha256(bytes) })) return { bytes, name };
    // Someone else opened it at the same moment, or the document was deleted meanwhile.
    await files.remove(companyId, pdfFile);
    return open(scope, kind, id, now);
  }

  return {
    /**
     * A document's PDF: the one that was made, or a new one if there's none yet. A draft has none.
     * Never inside a transaction: its snapshot could hide the file someone else just made.
     */
    open,
    /** Deletes one document's file, or all of a company's, once their rows are gone. */
    remove: (companyId: string, file: string) => files.remove(companyId, file),
    removeAll: (companyId: string) => files.removeAll(companyId),
  };
}

/** The country the document was written in, which `printedSeller` took from the company. */
const countryOf = (seller: PrintedSeller) => seller.country as CountryCode;
