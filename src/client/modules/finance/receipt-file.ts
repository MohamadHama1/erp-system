// Getting a receipt ready and sending it (SPEC-finance §7, INP-5, T50).
// - A picture is turned upright, made at most 2,500 pixels long and saved as a JPEG, here in the
//   browser: a phone's photo then fits, stays easy to read, and loses where it was taken before it's
//   sent. The server trusts none of that and checks the file itself.
// - A PDF goes exactly as it is.
// - The file's own name is never sent.
import {
  maxReceiptBytes,
  type Expense,
  type ReceiptType,
} from '../../../shared/finance/expense.ts';
import { ApiError, api } from '../../lib/api.ts';

/** JPEG first: that's what an iPhone turns its own photos into (WebKit bug 292350). */
export const receiptAccept = 'image/jpeg,image/png,image/webp,application/pdf';

const maxSide = 2500;
/** Small print stays sharp at this. The second is for a picture that's still over the limit. */
const qualities = [0.85, 0.6] as const;

/** What will be sent. */
export interface PickedReceipt {
  type: ReceiptType;
  file: Blob;
}

/** Why a receipt wasn't taken: by the browser, or by the server's own checks. */
export type ReceiptProblem =
  | 'type'
  | 'size'
  | 'dimensions'
  | 'structure'
  | 'full'
  | 'limit'
  | 'demoSize' // a demo company takes smaller files, and only a few (SPEC-website §9.3)
  | 'demoFull'
  | 'failed';

export function fitWithin(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const scaled = (side: number) => Math.max(1, Math.round(side * scale));
  return { width: scaled(width), height: scaled(height) };
}

const jpegOf = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

/** What will be sent for the file someone picked, or why it can't be. */
export async function prepareReceipt(file: File): Promise<PickedReceipt | ReceiptProblem> {
  if (file.type === 'application/pdf') {
    return file.size > maxReceiptBytes ? 'size' : { type: 'pdf', file };
  }
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return 'type'; // no picture, or one this browser can't read
  }
  const canvas = document.createElement('canvas');
  Object.assign(canvas, fitWithin(picture.width, picture.height));
  const drawing = canvas.getContext('2d');
  if (drawing === null) return 'failed';
  // A JPEG has no see-through parts, so they'd turn black.
  drawing.fillStyle = 'white';
  drawing.fillRect(0, 0, canvas.width, canvas.height);
  drawing.imageSmoothingQuality = 'high';
  drawing.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  for (const quality of qualities) {
    const jpeg = await jpegOf(canvas, quality);
    if (jpeg === null) return 'failed';
    if (jpeg.size <= maxReceiptBytes) return { type: 'jpeg', file: jpeg };
  }
  return 'size';
}

const checks = new Set<string>(['type', 'size', 'dimensions', 'structure']);

/** Why sending it failed. */
export function receiptProblemOf(error: unknown): ReceiptProblem {
  if (!(error instanceof ApiError)) return 'failed';
  const { status, code, fields } = error;
  if (status === 413) return 'size';
  if (status === 415) return 'type';
  if (status === 429) return 'limit';
  if (code === 'RECEIPTS_FULL') return 'full';
  if (code === 'DEMO_UPLOADS_FULL') return 'demoFull';
  const check = fields.body ?? '';
  if (check === 'demo-size') return 'demoSize';
  return checks.has(check) ? (check as ReceiptProblem) : 'failed';
}

/** An expense's own route, with the version its change starts from. */
const receiptPath = (path: string, updatedAt: string) =>
  `${path}/receipt?updatedAt=${encodeURIComponent(updatedAt)}`;

export const sendReceipt = (path: string, updatedAt: string, { file }: PickedReceipt) =>
  api.putFile<Expense>(receiptPath(path, updatedAt), file);

export const removeReceipt = (path: string, updatedAt: string) =>
  api.delete<Expense>(receiptPath(path, updatedAt));

let unsent: { expenseId: string; receipt: PickedReceipt; problem: ReceiptProblem } | undefined;

/**
 * A receipt whose expense was saved, but that didn't go through itself. The expense's page offers it
 * again, since a photo taken from the form can be nowhere else on the phone. Only in this tab's
 * memory: it's gone once the page is closed or reloaded.
 */
export const unsentReceipt = {
  keep(expenseId: string, receipt: PickedReceipt, problem: ReceiptProblem): void {
    unsent = { expenseId, receipt, problem };
  },
  of: (expenseId: string) =>
    unsent?.expenseId === expenseId
      ? { receipt: unsent.receipt, problem: unsent.problem }
      : undefined,
  forget(): void {
    unsent = undefined;
  },
};
