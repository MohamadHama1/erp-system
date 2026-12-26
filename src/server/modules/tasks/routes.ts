// The routes of projects (T38) and tasks (T39), SPEC-tasks §11.
// - Everyone reads what's within their reach: Owners and Managers everything, an Employee the
//   projects they're on, those projects' tasks and their own. Out of reach is 404, like one that
//   doesn't exist (ADM-1).
// - Creating, changing, archiving and deleting projects need `projects:manage`. Whoever can see a
//   task can change it, and deleting one is for whoever created it and the Owners and Managers.
// - Addresses hold IDs, codes and page numbers only, never a name or a title (LOG-2).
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
import {
  assignableQuery,
  taskBody,
  taskListQuery,
  taskParams,
  taskSaveBody,
  taskStatusBody,
  type ProjectChoices,
  type Task,
  type TaskPage,
} from '../../../shared/tasks/task.ts';
import { sendError } from '../../http/errors.ts';
import { noBody, type ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { signedIn } from '../identity/tenant.ts';
import { createProjects, type ProjectProblem, type ProjectSources } from './projects.ts';
import { createTasks, type TaskProblem } from './tasks.ts';

export type TaskRouteOptions = ProjectSources & { now: () => Date };

type Problem = ProjectProblem | TaskProblem;

const problems: Record<
  Problem,
  { status: number; code?: string; fields?: Record<string, string> }
> = {
  'not-found': { status: 404 },
  archived: { status: 409, code: 'PROJECT_ARCHIVED' },
  'changed-meanwhile': { status: 409, code: 'CHANGED_MEANWHILE' },
  'no-such-customer': { status: 422, fields: { 'body.customerId': cannotBeChosen } },
  'no-such-person': { status: 422, fields: { 'body.memberIds': cannotBeChosen } },
  'has-tasks': { status: 409, code: 'PROJECT_HAS_TASKS' },
  'no-such-project': { status: 422, fields: { 'body.projectId': cannotBeChosen } },
  'no-such-assignee': { status: 422, fields: { 'body.assigneeId': cannotBeChosen } },
  'project-done': { status: 409, code: 'PROJECT_DONE' },
  'not-the-creator': { status: 403 },
};

export function registerTaskRoutes(app: FastifyInstance, options: TaskRouteOptions): void {
  const { now, ...sources } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const projects = createProjects(sources);
  const tasks = createTasks(sources);
  const read = 'tasks:read';
  const write = 'tasks:write';
  const manage = 'projects:manage';

  function refuse(request: FastifyRequest, reply: FastifyReply, problem: Problem) {
    const { status, ...extra } = problems[problem];
    if (problem === 'not-the-creator') {
      logSecurityEvent(request, 'access_denied', 'blocked', { reason: problem });
    }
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
      const me = signedIn(request);
      const { updatedAt, ...details } = request.body;
      const saved = await projects.save(me.companyId, request.params.id, details, {
        by: me.userId,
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
    { config: { access: manage }, schema: { params: projectParams, body: noBody } },
    async (request, reply) => {
      const removed = await projects.remove(signedIn(request).companyId, request.params.id);
      if (typeof removed === 'string') return refuse(request, reply, removed);
      return reply.code(204).send();
    },
  );

  /** The task as it is now, or what stood in the way of the change. */
  async function answerTask(
    request: FastifyRequest,
    reply: FastifyReply,
    result: { id: string } | TaskProblem,
  ): Promise<Task | FastifyReply> {
    if (typeof result === 'string') return refuse(request, reply, result);
    const me = signedIn(request);
    const task = await tasks.one(me.company, me, result.id, now());
    if (task === undefined) return refuse(request, reply, 'not-found');
    void reply.header('cache-control', 'no-store');
    return task;
  }

  routes.get(
    '/api/c/:workspace/tasks',
    {
      config: { access: read },
      schema: { params: workspaceParams, querystring: taskListQuery },
    },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      return (await tasks.list(me.company, me, request.query, now())) satisfies TaskPage;
    },
  );

  // Whom the asker can give a task to, or put on a project (§5): names only.
  routes.get(
    '/api/c/:workspace/tasks/people',
    {
      config: { access: write },
      schema: { params: workspaceParams, querystring: assignableQuery },
    },
    async (request, reply) => {
      const me = signedIn(request);
      const people = await tasks.people(me.company, me, request.query.project ?? null);
      if (people === undefined) return refuse(request, reply, 'not-found');
      void reply.header('cache-control', 'no-store');
      return people satisfies AssignablePeople;
    },
  );

  // The projects to choose from, for a task and for the list's filter.
  routes.get(
    '/api/c/:workspace/tasks/projects',
    { config: { access: read }, schema: { params: workspaceParams } },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      return (await tasks.projects(me.company, me)) satisfies ProjectChoices;
    },
  );

  routes.get(
    '/api/c/:workspace/tasks/:id',
    { config: { access: read }, schema: { params: taskParams } },
    (request, reply) => answerTask(request, reply, { id: request.params.id }),
  );

  routes.post(
    '/api/c/:workspace/tasks',
    { config: { access: write }, schema: { params: workspaceParams, body: taskBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const created = await tasks.create(me.companyId, me, request.body, now());
      return answerTask(request, reply.code(201), created);
    },
  );

  routes.put(
    '/api/c/:workspace/tasks/:id',
    { config: { access: write }, schema: { params: taskParams, body: taskSaveBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { updatedAt, ...details } = request.body;
      const saved = await tasks.save(me.companyId, me, request.params.id, details, {
        basedOn: new Date(updatedAt),
        now: now(),
      });
      return answerTask(request, reply, saved);
    },
  );

  routes.post(
    '/api/c/:workspace/tasks/:id/status',
    { config: { access: write }, schema: { params: taskParams, body: taskStatusBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id } = request.params;
      return answerTask(
        request,
        reply,
        await tasks.setStatus(me.companyId, me, id, request.body, now()),
      );
    },
  );

  routes.delete(
    '/api/c/:workspace/tasks/:id',
    { config: { access: write }, schema: { params: taskParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const removed = await tasks.remove(me.companyId, me, request.params.id);
      if (typeof removed === 'string') return refuse(request, reply, removed);
      return reply.code(204).send();
    },
  );
}
