// The rules for what people write under a customer (notes, SPEC-customers §6, T33) and under a task
// (comments, SPEC-tasks §8, T41). They're the same, so people learn them once. Shared by the browser
// and the server, which has the final say (INP-1).
import { z } from 'zod';
import { pageCursor } from './cursor.ts';
import { requiredLines } from './fields.ts';

/** Characters each. */
export const maxRemarkLength = 2000;
/** How many a page holds, the newest first. */
export const remarkPageSize = 20;

/** A new one, or a changed one. Its author and time are never in it: they come from the session. */
export const remarkBody = z.object({ body: requiredLines(maxRemarkLength) }).strict();
export type RemarkInput = z.input<typeof remarkBody>;

/** `?before=<cursor>` for the ones before those. */
export const remarkListQuery = z.object({ before: pageCursor.optional() }).strict();

export interface Remark {
  id: string;
  /** Plain text, with its line breaks. */
  body: string;
  /** Who wrote it, by their current name, or null once their account is gone. */
  author: string | null;
  /** Whether the reader wrote it, and so may change it. */
  mine: boolean;
  /** ISO 8601. */
  createdAt: string;
  /** When its author last changed it, or null. */
  editedAt: string | null;
}
