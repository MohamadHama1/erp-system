// The notes' routes (SPEC-customers §9, T33). Everyone in the company reads and writes them.
// Changing one is its author's alone, and deleting one its author's, an Owner's or a Manager's:
// the note's row decides, so notes.ts checks it, and a refusal is logged here with who tried
// (LOG-1). A note's text never reaches a log (LOG-2).
// The global CSRF and Origin checks cover every write (SES-3).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { customerParams } from '../../../shared/customers/customer.ts';
import {
  noteBody,
  noteListQuery,
  noteParams,
  type Note,
  type NotePage,
} from '../../../shared/customers/note.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { sendError } from '../../http/errors.ts';
import { noBody, type ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { signedIn } from '../identity/tenant.ts';
import { createNoteStore, type MemberNames, type NoteActor, type NoteProblem } from './notes.ts';

export interface NoteRouteOptions {
  names: MemberNames;
  now: () => Date;
}

function refuse(request: FastifyRequest, reply: FastifyReply, problem: NoteProblem): FastifyReply {
  switch (problem) {
    case 'not-found':
      return sendError(request, reply, 404);
    case 'archived':
      return sendError(request, reply, 409, { code: 'CUSTOMER_ARCHIVED' });
    case 'not-the-author':
      logSecurityEvent(request, 'access_denied', 'blocked', { reason: 'not-the-author' });
      return sendError(request, reply, 403);
  }
}

export function registerNoteRoutes(app: FastifyInstance, { names, now }: NoteRouteOptions): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const store = createNoteStore(names);
  const list = '/api/c/:workspace/customers/:id/notes';
  const one = `${list}/:noteId` as const;
  const write = 'customers:note';

  function who(request: FastifyRequest) {
    const { company, userId, role } = signedIn(request);
    const actor: NoteActor = { userId, manages: can(role, 'customers:manage') };
    return { company, actor };
  }

  function answer(
    request: FastifyRequest,
    reply: FastifyReply,
    result: Note | NoteProblem,
  ): Note | FastifyReply {
    if (typeof result === 'string') return refuse(request, reply, result);
    void reply.header('cache-control', 'no-store');
    return result;
  }

  routes.get(
    list,
    {
      config: { access: 'customers:read' },
      schema: { params: customerParams, querystring: noteListQuery },
    },
    async (request, reply) => {
      const { company, actor } = who(request);
      const { id } = request.params;
      const page = await store.page(company, actor.userId, id, request.query.before);
      if (page === undefined) return sendError(request, reply, 404);
      void reply.header('cache-control', 'no-store');
      return page satisfies NotePage;
    },
  );

  routes.post(
    list,
    { config: { access: write }, schema: { params: customerParams, body: noteBody } },
    async (request, reply) => {
      const { company, actor } = who(request);
      const { id } = request.params;
      const added = await store.add(company, actor, id, request.body.body, now());
      return answer(request, reply.code(201), added);
    },
  );

  routes.put(
    one,
    { config: { access: write }, schema: { params: noteParams, body: noteBody } },
    async (request, reply) => {
      const { company, actor } = who(request);
      const { id: customerId, noteId } = request.params;
      const note = { customerId, noteId };
      return answer(
        request,
        reply,
        await store.edit(company, actor, note, request.body.body, now()),
      );
    },
  );

  routes.delete(
    one,
    { config: { access: write }, schema: { params: noteParams, body: noBody } },
    async (request, reply) => {
      const { company, actor } = who(request);
      const { id: customerId, noteId } = request.params;
      const result = await store.remove(company, actor, { customerId, noteId });
      if (result !== 'removed') return refuse(request, reply, result);
      return reply.code(204).send();
    },
  );
}
