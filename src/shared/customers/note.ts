// Notes on a customer (SPEC-customers §6, §9, T33), shared by the browser and the server so both
// check the same rules. The server has the final say (INP-1).
import { z } from 'zod';
import { pageCursor } from '../cursor.ts';
import { requiredLines } from '../fields.ts';
import { customerParams } from './customer.ts';

/** Characters per note. */
export const maxNoteLength = 2000;
/** Notes per page, newest first. */
export const notePageSize = 20;

/** A new note, or a changed one. Its author and time are never in it: they come from the session. */
export const noteBody = z.object({ body: requiredLines(maxNoteLength) }).strict();
export type NoteInput = z.input<typeof noteBody>;

/** `?before=<cursor>` for older notes. */
export const noteListQuery = z.object({ before: pageCursor.optional() }).strict();

/** One note, by its ID, on the customer in the URL. */
export const noteParams = customerParams.extend({ noteId: z.uuid() }).strict();

export interface Note {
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

/** `GET …/customers/:id/notes`. */
export interface NotePage {
  notes: Note[];
  /** The cursor for older notes, or null when there are none. */
  next: string | null;
}
