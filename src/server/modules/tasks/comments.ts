// Comments on a task (SPEC-tasks §5, §8, §9, T41), always through the company scope (TEN-1).
// - They go with the task: whoever can open it reads and writes them, and nobody else, not even
//   their own from before. A comment's ID under another task is no comment.
// - A comment is its author's words. They change it, and nobody else does. They delete it, and so
//   can an Owner or a Manager.
// - Every write holds the company's row, as a task's own writes do, so a comment can't slip into a
//   project that's just being archived, or come from someone who's just being taken off it.
// - Whoever has the task and whoever created it hear about a new one, in the same transaction.
// - Names are looked up after the transaction. That takes another database connection, and people
//   writing at once, each holding one and waiting for a second, would use up the pool.
import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, lt, or } from 'drizzle-orm';
import { cursorOf, parseCursor } from '../../../shared/cursor.ts';
import { reachOf } from '../../../shared/identity/permissions.ts';
import {
  commentPageSize,
  type CommentPage,
  type TaskComment,
} from '../../../shared/tasks/comment.ts';
import { retryOnClash } from '../../db/batches.ts';
import { memberships, taskComments, tasks } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { notify } from '../notifications/notify.ts';
import type { ProjectSources } from './projects.ts';
import { canOpen, tasksWithinReach, type Asker } from './reach.ts';
import { lockedTask } from './tasks.ts';

type Row = typeof taskComments.$inferSelect;

export type CommentProblem = 'not-found' | 'not-the-author' | 'archived';

/** A comment, by its own ID and its task's. */
export interface CommentKey {
  readonly taskId: string;
  readonly commentId: string;
}

export function createComments({ names, transaction }: ProjectSources) {
  async function toComments(
    scope: CompanyScope,
    reader: Asker,
    rows: readonly Row[],
  ): Promise<TaskComment[]> {
    const authors = new Set(rows.flatMap((row) => row.authorUserId ?? []));
    const nameOf = await names(scope, [...authors]);
    return rows.map((row) => ({
      id: row.id,
      body: row.body,
      author: nameOf.get(row.authorUserId ?? '') ?? null,
      mine: row.authorUserId === reader.userId,
      createdAt: row.createdAt.toISOString(),
      editedAt: row.editedAt?.toISOString() ?? null,
    }));
  }

  /** Work on the comments of the company's tasks, one at a time (see tasks.ts). */
  const write = <R>(companyId: string, work: (scope: CompanyScope) => Promise<R>): Promise<R> =>
    retryOnClash(() => transaction(companyId, (scope) => work(scope)));

  /** Runs `change` on a comment its asker may change, unless the task's project is archived. */
  function changing<R>(
    companyId: string,
    asker: Asker,
    { taskId, commentId }: CommentKey,
    allowed: (row: Row) => boolean,
    change: (scope: CompanyScope, row: Row) => Promise<R>,
  ): Promise<R | CommentProblem> {
    return write(companyId, async (scope) => {
      const task = await lockedTask(scope, asker, taskId);
      if (task === undefined) return 'not-found';
      const [row] = await scope
        .select()
        .from(taskComments)
        .where(and(eq(taskComments.id, commentId), eq(taskComments.taskId, taskId)));
      if (row === undefined) return 'not-found';
      if (!allowed(row)) return 'not-the-author';
      if (task.archived) return 'archived';
      return change(scope, row);
    });
  }

  /** Tells whoever has the task and whoever created it, if they can still open it (§9). */
  async function tell(
    scope: CompanyScope,
    author: Asker,
    task: typeof tasks.$inferSelect,
    now: Date,
  ): Promise<void> {
    const named = [task.assigneeUserId, task.createdBy].filter((one) => one !== null);
    if (named.length === 0) return;
    const able = await scope
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(and(inArray(memberships.userId, named), canOpen(scope, task)));
    await notify(
      scope,
      {
        recipients: able.map(({ userId }) => userId),
        type: 'task.commented',
        subject: { kind: 'task', id: task.id },
        actorUserId: author.userId,
        params: {},
      },
      now,
    );
  }

  return {
    toComments,

    /** A page of a task's comments, the newest first, or undefined when it's out of reach. */
    async page(
      scope: CompanyScope,
      asker: Asker,
      taskId: string,
      before: string | undefined,
    ): Promise<CommentPage | undefined> {
      const visible = and(eq(tasks.id, taskId), tasksWithinReach(scope, asker));
      if ((await scope.count(tasks, visible)) === 0) return undefined;
      const start = before === undefined ? undefined : parseCursor(before);
      const rows = await scope
        .select()
        .from(taskComments)
        .where(
          and(
            eq(taskComments.taskId, taskId),
            start === undefined
              ? undefined
              : or(
                  lt(taskComments.createdAt, start.at),
                  and(eq(taskComments.createdAt, start.at), lt(taskComments.id, start.id)),
                ),
          ),
        )
        .orderBy(desc(taskComments.createdAt), desc(taskComments.id))
        .limit(commentPageSize + 1);
      const comments = await toComments(scope, asker, rows.slice(0, commentPageSize));
      const last = comments.at(-1);
      const next =
        rows.length > commentPageSize && last !== undefined
          ? cursorOf({ at: last.createdAt, id: last.id })
          : null;
      return { comments, next };
    },

    add(
      companyId: string,
      author: Asker,
      taskId: string,
      body: string,
      now: Date,
    ): Promise<Row | CommentProblem> {
      return write(companyId, async (scope) => {
        const task = await lockedTask(scope, author, taskId);
        if (task === undefined) return 'not-found';
        if (task.archived) return 'archived';
        const row = {
          id: randomUUID(),
          taskId,
          authorUserId: author.userId,
          body,
          createdAt: now,
          editedAt: null,
        };
        await scope.insert(taskComments).values(row);
        await tell(scope, author, task.row, now);
        return { ...row, companyId };
      });
    },

    /** The author's own words are theirs to change, and nobody else's (§8). */
    edit(
      companyId: string,
      asker: Asker,
      key: CommentKey,
      body: string,
      now: Date,
    ): Promise<Row | CommentProblem> {
      return changing(
        companyId,
        asker,
        key,
        (row) => row.authorUserId === asker.userId,
        async (scope, row): Promise<Row> => {
          // The same text again isn't a change, so it isn't marked as one.
          if (row.body === body) return row;
          const change = { body, editedAt: now };
          await scope.update(taskComments).set(change).where(eq(taskComments.id, row.id));
          return { ...row, ...change };
        },
      );
    },

    /** Deletes one, and says whose it was: null once their account is gone. */
    remove(
      companyId: string,
      asker: Asker,
      key: CommentKey,
    ): Promise<{ authorUserId: string | null } | CommentProblem> {
      return changing(
        companyId,
        asker,
        key,
        (row) => row.authorUserId === asker.userId || reachOf(asker.role, 'tasks:write') === 'all',
        async (scope, { id, authorUserId }) => {
          await scope.delete(taskComments).where(eq(taskComments.id, id));
          return { authorUserId };
        },
      );
    },
  };
}
