// Notes on a customer (SPEC-customers §6, §9, T33): plain text by the rules in remarks.ts, which
// comments on a task share.
import { z } from 'zod';
import type { Remark } from '../remarks.ts';
import { customerParams } from './customer.ts';

export {
  maxRemarkLength as maxNoteLength,
  remarkBody as noteBody,
  remarkListQuery as noteListQuery,
  remarkPageSize as notePageSize,
} from '../remarks.ts';

/** One note, by its ID, on the customer in the URL. */
export const noteParams = customerParams.extend({ noteId: z.uuid() }).strict();

export type Note = Remark;

/** `GET …/customers/:id/notes`. */
export interface NotePage {
  /** The newest first. */
  notes: Note[];
  /** The cursor for older notes, or null when there are none. */
  next: string | null;
}
