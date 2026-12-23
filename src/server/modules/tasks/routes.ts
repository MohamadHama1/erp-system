// The project routes (SPEC-tasks §11, T38). The tasks' own come with T39.
// - Everyone reads what's within their reach: Owners and Managers every project, an Employee the ones
//   they're on. Out of reach is 404, like one that doesn't exist (ADM-1).
// - Creating, changing, archiving and deleting need `projects:manage`.
// - Addresses hold IDs, codes and page numbers only, never a name (LOG-2).
// Everything goes through the company scope (TEN-1), and the global CSRF and Origin checks cover the
// writes (SES-3).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { workspaceParams } from '../../../shared/identity/session.ts';
import {
  cannotBeChosen,
  projectBody,
  projectListQuery,
  projectParams,
  projectSaveBody,
  projectStatusBody,
  type AssignablePeople,
  type Project,
  type ProjectPage,
} from '../../../shared/tasks/project.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { signedIn } from '../identity/tenant.ts';
import { createProjects, type ProjectProblem, type ProjectSources } from './projects.ts';

export type TaskRouteOptions = ProjectSources & { now: () => Date };

const problems: Record<
  ProjectProblem,
  { status: number; code?: string; fields?: Record<string, string> }
> = {
  'not-found': { status: 404 },
  archived: { status: 409, code: 'PROJECT_ARCHIVED' },
  'changed-meanwhile': { status: 409, code: 'CHANGED_MEANWHILE' },
  'no-such-customer': { status: 422, fields: { 'body.customerId': cannotBeChosen } },
  'no-such-person': { status: 422, fields: { 'body.memberIds': cannotBeChosen } },
};

export function registerTaskRoutes(app: FastifyInstance, options: TaskRouteOptions): void {
  const { now, ...sources } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const projects = createProjects(sources);
  const read = 'tasks:read';
  const manage = 'projects:manage';

  function refuse(request: FastifyRequest, reply: FastifyReply, problem: ProjectProblem) {
    const { status, ...extra } = problems[problem];
    return sendError(request, reply, status, extra);
  }

  /** The project as it is now, or what stood in the way of the change. */
  async function answer(
    request: FastifyRequest,
    reply: FastifyReply,
    result: { id: string } | ProjectProblem,
  ): Promise<Project | FastifyReply> {
    if (typeof result === 'string') return refuse(request, reply, result);
    const me = signedIn(request);
    const project = await projects.one(me.company, me, result.id);
    if (project === undefined) return refuse(request, reply, 'not-found');
    void reply.header('cache-control', 'no-store');
    return project;
  }

  routes.get(
    '/api/c/:workspace/projects',
    {
      config: { access: read },
      schema: { params: workspaceParams, querystring: projectListQuery },
    },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      return (await projects.list(me.company, me, request.query)) satisfies ProjectPage;
    },
  );

  routes.get(
    '/api/c/:workspace/projects/:id',
    { config: { access: read }, schema: { params: projectParams } },
    (request, reply) => answer(request, reply, { id: request.params.id }),
  );

  routes.post(
    '/api/c/:workspace/projects',
    { config: { access: manage }, schema: { params: workspaceParams, body: projectBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const created = await projects.create(me.companyId, me.userId, request.body, now());
      return answer(request, reply.code(201), created);
    },
  );

  routes.put(
    '/api/c/:workspace/projects/:id',
    { config: { access: manage }, schema: { params: projectParams, body: projectSaveBody } },
    async (request, reply) => {
      const { updatedAt, ...details } = request.body;
      const saved = await projects.save(signedIn(request).companyId, request.params.id, details, {
        basedOn: new Date(updatedAt),
        now: now(),
      });
      return answer(request, reply, saved);
    },
  );

  routes.post(
    '/api/c/:workspace/projects/:id/status',
    { config: { access: manage }, schema: { params: projectParams, body: projectStatusBody } },
    async (request, reply) => {
      const { companyId } = signedIn(request);
      const changed = await projects.setStatus(companyId, request.params.id, request.body, now());
      return answer(request, reply, changed);
    },
  );

  routes.delete(
    '/api/c/:workspace/projects/:id',
    { config: { access: manage }, schema: { params: projectParams } },
    async (request, reply) => {
      const removed = await projects.remove(signedIn(request).companyId, request.params.id);
      if (typeof removed === 'string') return refuse(request, reply, removed);
      return reply.code(204).send();
    },
  );

  // Whom the asker can choose, for a project's people now and a task's assignee in T39 (§5).
  routes.get(
    '/api/c/:workspace/tasks/people',
    { config: { access: 'tasks:write' }, schema: { params: workspaceParams } },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      return { people: await projects.people(me.company, me) } satisfies AssignablePeople;
    },
  );
}
