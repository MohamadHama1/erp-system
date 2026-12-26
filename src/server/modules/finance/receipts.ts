// The receipts' files (SPEC-finance §7, INP-5, T50).
// - A photo or a PDF by its content, whatever it's called or says it is. A photo loses its metadata,
//   and a PDF is kept exactly as it came, never opened.
// - On disk it's encrypted (DB-3) and bound to its expense, under a random name in
//   uploads/finance/<company>/. The row holds the name, the size and the SHA-256 of what's in it.
// - A file that's gone, was changed, or belongs to another expense is refused.
import { createHash } from 'node:crypto';
import { maxReceiptBytes, type ReceiptType } from '../../../shared/finance/expense.ts';
import type { expenses } from '../../db/schema/index.ts';
import { companyFiles, isMissing } from '../../files/company-files.ts';
import { checkImage, type FileProblem } from '../../files/images.ts';
import { pdfProblem } from '../../files/pdf.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';

export interface Receipt {
  readonly type: ReceiptType;
  readonly bytes: Buffer;
}

export type ReceiptCheck =
  ({ readonly ok: true } & Receipt) | { readonly ok: false; readonly problem: FileProblem };

export function checkReceipt(bytes: Buffer): ReceiptCheck {
  const problem = pdfProblem(bytes, maxReceiptBytes);
  if (problem === undefined) return { ok: true, type: 'pdf', bytes };
  if (problem !== 'type') return { ok: false, problem };
  return checkImage(bytes, { types: ['jpeg'], maxBytes: maxReceiptBytes });
}

type Row = typeof expenses.$inferSelect;
/** What the row says about its file. */
export type StoredReceipt = {
  [Column in 'receiptFile' | 'receiptType' | 'receiptBytes' | 'receiptSha256']: NonNullable<
    Row[Column]
  >;
};

export type Receipts = ReturnType<typeof createReceipts>;

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export function createReceipts({
  cipher,
  storageDir,
}: {
  cipher: FieldCipher;
  storageDir: string;
}) {
  const files = companyFiles(storageDir, { folder: 'finance', extensions: ['enc'] });

  return {
    /** Encrypts a receipt for this expense and saves it: what its row has to say then. */
    async save(
      companyId: string,
      expenseId: string,
      { type, bytes }: Receipt,
    ): Promise<StoredReceipt> {
      const whose = { companyId, kind: 'receipt', documentId: expenseId } as const;
      return {
        receiptFile: await files.save(companyId, 'enc', cipher.encryptFile(bytes, whose)),
        receiptType: type,
        receiptBytes: bytes.length,
        receiptSha256: sha256(bytes),
      };
    },

    /**
     * An expense's receipt as it came in: null when it has none, and undefined when the file on
     * disk isn't it any more.
     */
    async open(
      companyId: string,
      row: Pick<Row, 'id' | 'receiptFile' | 'receiptType' | 'receiptSha256'>,
    ): Promise<Receipt | null | undefined> {
      if (row.receiptFile === null || row.receiptType === null) return null;
      let sealed: Buffer;
      try {
        sealed = await files.read(companyId, row.receiptFile);
      } catch (error) {
        if (isMissing(error)) return undefined;
        throw error;
      }
      try {
        const whose = { companyId, kind: 'receipt', documentId: row.id } as const;
        const bytes = cipher.decryptFile(sealed, whose);
        return sha256(bytes) === row.receiptSha256 ? { type: row.receiptType, bytes } : undefined;
      } catch {
        return undefined;
      }
    },

    /** Deletes files whose rows are gone or point elsewhere now. */
    remove: async (companyId: string, ...names: (string | null)[]) => {
      for (const name of names) if (name !== null) await files.remove(companyId, name);
    },
    removeAll: (companyId: string) => files.removeAll(companyId),
  };
}
