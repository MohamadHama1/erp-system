// Comments on a task (SPEC-tasks §8, §11, T41): plain text by the rules in remarks.ts, which notes on
// a customer share.
import { z } from 'zod';
import type { Remark } from '../remarks.ts';
import { taskParams } from './task.ts';

export {
  maxRemarkLength as maxCommentLength,
  remarkBody as commentBody,
  remarkListQuery as commentListQuery,
  remarkPageSize as commentPageSize,
} from '../remarks.ts';

/** One comment, by its ID, on the task in the URL. */
export const commentParams = taskParams.extend({ commentId: z.uuid() }).strict();

export type TaskComment = Remark;

/** `GET …/tasks/:id/comments`. */
export interface CommentPage {
  /** The newest first, though the page shows them the other way round. */
  comments: TaskComment[];
  /** The cursor for earlier comments, or null when there are none. */
  next: string | null;
}
