// The comments' routes (SPEC-tasks §8, §11, T41). Whoever can open the task reads and writes them,
// and the comment's row decides who may change or delete it, so comments.ts checks that. A refusal
// is logged here with who tried, and so is deleting someone else's comment, with whose it was
// (LOG-1). A comment's text never reaches a log (LOG-2).
// The global CSRF and Origin checks cover every write (SES-3).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  commentBody,
  commentListQuery,
  commentParams,
  type CommentPage,
  type TaskComment,
} from '../../../shared/tasks/comment.ts';
import { taskParams } from '../../../shared/tasks/task.ts';
import { sendError } from '../../http/errors.ts';
import { noBody, type ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { signedIn } from '../identity/tenant.ts';
import { createComments, type CommentProblem } from './comments.ts';
import type { TaskRouteOptions } from './routes.ts';

function refuse(
  request: FastifyRequest,
  reply: FastifyReply,
  problem: CommentProblem,
): FastifyReply {
  switch (problem) {
    case 'not-found':
      return sendError(request, reply, 404);
    case 'archived':
      return sendError(request, reply, 409, { code: 'PROJECT_ARCHIVED' });
    case 'not-the-author':
      logSecurityEvent(request, 'access_denied', 'blocked', { reason: problem });
      return sendError(request, reply, 403);
  }
}

export function registerCommentRoutes(app: FastifyInstance, options: TaskRouteOptions): void {
  const { now, ...sources } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const comments = createComments(sources);
  const list = '/api/c/:workspace/tasks/:id/comments';
  const one = `${list}/:commentId` as const;
  const read = 'tasks:read';
  const write = 'tasks:write';

  /** The comment as its author sees it, or what stood in the way. */
  async function answer(
    request: FastifyRequest,
    reply: FastifyReply,
    result: Awaited<ReturnType<typeof comments.add>>,
  ): Promise<TaskComment | FastifyReply> {
    if (typeof result === 'string') return refuse(request, reply, result);
    const me = signedIn(request);
    const [comment] = await comments.toComments(me.company, me, [result]);
    if (comment === undefined) throw new Error('no comment');
    void reply.header('cache-control', 'no-store');
    return comment;
  }

  routes.get(
    list,
    { config: { access: read }, schema: { params: taskParams, querystring: commentListQuery } },
    async (request, reply) => {
      const me = signedIn(request);
      const page = await comments.page(me.company, me, request.params.id, request.query.before);
      if (page === undefined) return refuse(request, reply, 'not-found');
      void reply.header('cache-control', 'no-store');
      return page satisfies CommentPage;
    },
  );

  routes.post(
    list,
    { config: { access: write }, schema: { params: taskParams, body: commentBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id } = request.params;
      const added = await comments.add(me.companyId, me, id, request.body.body, now());
      return answer(request, reply.code(201), added);
    },
  );

  routes.put(
    one,
    { config: { access: write }, schema: { params: commentParams, body: commentBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id: taskId, commentId } = request.params;
      const key = { taskId, commentId };
      const saved = await comments.edit(me.companyId, me, key, request.body.body, now());
      return answer(request, reply, saved);
    },
  );

  routes.delete(
    one,
    { config: { access: write }, schema: { params: commentParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id: taskId, commentId } = request.params;
      const removed = await comments.remove(me.companyId, me, { taskId, commentId });
      if (typeof removed === 'string') return refuse(request, reply, removed);
      const { authorUserId } = removed;
      if (authorUserId !== me.userId) {
        logSecurityEvent(
          request,
          'task_comment_removed',
          'succeeded',
          authorUserId === null ? {} : { memberId: authorUserId },
        );
      }
      return reply.code(204).send();
    },
  );
}
