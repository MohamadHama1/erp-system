// The customer routes (SPEC-customers §9, T32). Every one goes through the company scope (TEN-1), so
// another company's customer answers 404, like one that doesn't exist. Everyone reads the list;
// adding, changing and archiving need `customers:manage` (ADM-1). Export and deletion are
// `privacy`'s.
// - A search is a POST with its text in the body: it's often a person's name, and addresses end up
//   in access logs (LOG-2).
// - Someone without `customers:manage` gets a customer without the VAT ID, which can hold a sole
//   trader's personnummer.
// The global CSRF and Origin checks cover every write (SES-3).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  customerBody,
  customerParams,
  customerSaveBody,
  customerSearchBody,
  customerStatusBody,
  type Customer,
  type CustomerPage,
  type CustomerTags,
} from '../../../shared/customers/customer.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { workspaceParams } from '../../../shared/identity/session.ts';
import type { AppConfig } from '../../config/env.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { signedIn } from '../identity/tenant.ts';
import { createCustomerStore, type SaveProblem } from './store.ts';

export interface CustomerRouteOptions {
  config: Pick<AppConfig, 'dataKey'>;
  now: () => Date;
}

const problems: Record<SaveProblem, { status: number; code?: string }> = {
  'not-found': { status: 404 },
  archived: { status: 409, code: 'CUSTOMER_ARCHIVED' },
  'changed-meanwhile': { status: 409, code: 'CHANGED_MEANWHILE' },
};

export function registerCustomerRoutes(app: FastifyInstance, options: CustomerRouteOptions): void {
  const { config, now } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const store = createCustomerStore(createFieldCipher(config.dataKey));
  const read = 'customers:read';
  const manage = 'customers:manage';

  function answer(
    request: FastifyRequest,
    reply: FastifyReply,
    result: Customer | SaveProblem | undefined,
  ): Customer | FastifyReply {
    if (result === undefined) return sendError(request, reply, 404);
    if (typeof result === 'string') {
      const { status, ...extra } = problems[result];
      return sendError(request, reply, status, extra);
    }
    void reply.header('cache-control', 'no-store');
    return result;
  }

  routes.post(
    '/api/c/:workspace/customers/search',
    { config: { access: read }, schema: { params: workspaceParams, body: customerSearchBody } },
    async (request, reply) => {
      void reply.header('cache-control', 'no-store');
      return (await store.search(signedIn(request).company, request.body)) satisfies CustomerPage;
    },
  );

  routes.get(
    '/api/c/:workspace/customers/tags',
    { config: { access: read }, schema: { params: workspaceParams } },
    async (request, reply) => {
      void reply.header('cache-control', 'no-store');
      return { tags: await store.tags(signedIn(request).company) } satisfies CustomerTags;
    },
  );

  routes.get(
    '/api/c/:workspace/customers/:id',
    { config: { access: read }, schema: { params: customerParams } },
    async (request, reply) => {
      const me = signedIn(request);
      const withVatId = can(me.role, manage);
      return answer(request, reply, await store.read(me.company, request.params.id, { withVatId }));
    },
  );

  routes.post(
    '/api/c/:workspace/customers',
    { config: { access: manage }, schema: { params: workspaceParams, body: customerBody } },
    async (request, reply) => {
      const created = await store.create(signedIn(request).company, request.body, now());
      return answer(request, reply.code(201), created);
    },
  );

  routes.put(
    '/api/c/:workspace/customers/:id',
    { config: { access: manage }, schema: { params: customerParams, body: customerSaveBody } },
    async (request, reply) => {
      const { updatedAt, ...details } = request.body;
      const saved = await store.save(signedIn(request).company, request.params.id, details, {
        basedOn: new Date(updatedAt),
        now: now(),
      });
      return answer(request, reply, saved);
    },
  );

  routes.post(
    '/api/c/:workspace/customers/:id/status',
    { config: { access: manage }, schema: { params: customerParams, body: customerStatusBody } },
    async (request, reply) => {
      const { id } = request.params;
      const { status } = request.body;
      return answer(
        request,
        reply,
        await store.setStatus(signedIn(request).company, id, status, now()),
      );
    },
  );
}
