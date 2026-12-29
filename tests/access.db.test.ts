// The ADM sweep (security_Rules.md ADM-1…3, SPEC-identity §10 and "T23: design and threat model").
// It walks every route the app has, so a new route is checked without being listed here:
// - every route declares public, a session, or a permission that's in the matrix
// - every permission route: each role without it gets 403 and an `access_denied` event, each role
//   with it gets past the guard (ADM-1)
// - the admin routes (permissions only the Owner holds) refuse a logged-out request, a Manager, an
//   Employee and an Owner without 2FA, and carry `X-Robots-Tag: noindex` (ADM-2)
// - nobody can change their own role, status or 2FA through the API (ADM-3)
// - the destructive actions ask for a code first (ADM-2)
// The record-level half of ADM-1 (another company's records) is the TEN-1 sweep in
// tests/tenancy.db.test.ts; each module tests its own `own` and `team` rules.
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { bankBody, detailsBody } from '../src/shared/company/profile.ts';
import { can, permissions } from '../src/shared/identity/permissions.ts';
import type { SessionRole } from '../src/shared/identity/session.ts';
import { createDatabase } from '../src/server/db/client.ts';
import {
  memberships,
  projects,
  securityEvents,
  twoFactors,
  users,
} from '../src/server/db/schema/index.ts';
import type { RouteEntry } from '../src/server/http/access.ts';
import { csrfHeaders } from './setup/csrf.ts';
import { testMigrateLogin } from './setup/db.ts';
import { createIdentityApp, type IdentityApp, type Person } from './setup/identity-app.ts';
import { withoutLimit } from './setup/schema-limits.ts';

const workspace = 'nordvik-lund';
const roles = ['owner', 'manager', 'employee'] as const;
// `job`: the daily job's route, which checks its own token (SPEC-privacy §11, src/server/jobs).
const accessOnly = new Set(['public', 'job', 'two-factor-setup', 'authenticated']);

let t: IdentityApp;
const people = {} as Record<SessionRole, Person>;
const membershipOf = {} as Record<SessionRole, string>;
const sessionOf = {} as Record<SessionRole, string>;
/** An Owner of another company who hasn't set up 2FA yet, signed in there. */
let ownerWithoutTwoFactor: { workspace: string; session: string };

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  const a = await t.addCompany(workspace, 'Nordvik & Lund AB');
  const b = await t.addCompany('bergmann-haustechnik', 'Bergmann Haustechnik GmbH');
  people.owner = await t.addPerson('Astrid Lindqvist', 'astrid@nordvik-lund.example');
  people.manager = await t.addPerson('Johan Ek', 'johan@nordvik-lund.example');
  people.employee = await t.addPerson('Layla Haddad', 'layla@nordvik-lund.example');
  for (const role of roles) {
    membershipOf[role] = await t.addMember(a, people[role].id, role);
    sessionOf[role] = await t.signIn(workspace, people[role]);
  }
  const greta = await t.addPerson('Greta Bergmann', 'greta@bergmann-haustechnik.example', {
    twoFactor: false,
  });
  await t.addMember(b, greta.id, 'owner');
  ownerWithoutTwoFactor = {
    workspace: 'bergmann-haustechnik',
    session: await t.signIn('bergmann-haustechnik', greta),
  };
});

afterAll(async () => {
  await t.close();
});

const key = (route: RouteEntry) => `${route.methods.join(',')} ${route.url}`;
const permissionRoutes = () =>
  t.app.routeInventory.filter((route) => !accessOnly.has(route.access));
/** Routes whose permission only the Owner holds: the admin area (ADM-2). */
const adminRoutes = () =>
  permissionRoutes().filter((route) =>
    roles.every((role) => can(role, route.access) === (role === 'owner')),
  );

/** Each method of a route, with made-up IDs, so nothing real is touched. */
function attempts(route: RouteEntry, at = workspace) {
  const url = route.url.replace(':workspace', at).replace(/:[a-zA-Z]+/g, () => randomUUID());
  return route.methods
    .filter((method) => method !== 'HEAD')
    .map((method) => ({ method: method as 'GET' | 'POST' | 'PUT' | 'DELETE', url }));
}

const codeOf = (res: LightMyRequestResponse) =>
  res.headers['content-type']?.includes('json') === true
    ? res.json<{ error?: { code?: string } }>().error?.code
    : undefined;

/** Whether the access guard turned the request away, rather than the route answering. */
const stoppedByGuard = (res: LightMyRequestResponse) =>
  res.statusCode === 401 ||
  (res.statusCode === 403 && ['FORBIDDEN', 'TWO_FACTOR_REQUIRED'].includes(codeOf(res) ?? ''));

describe('the routes and the matrix', () => {
  it('sees the permission routes', () => {
    expect(permissionRoutes().length).toBeGreaterThan(0);
    expect(adminRoutes().length).toBeGreaterThan(0);
  });

  it('declares on every route public, a job, a session, or a permission in the matrix', () => {
    const unknown = permissionRoutes()
      .filter((route) => !Object.hasOwn(permissions, route.access))
      .map(key);
    expect(unknown).toEqual([]);
  });
});

/** Routes that read nothing from the request, so they have nothing to parse. */
const takesNoInput = new Set([
  'GET /',
  'GET /*',
  'GET /api/health',
  'GET /api/csrf-token',
  'GET /api/signup/form',
  // ERP System's legal pages (SPEC-privacy §8.1): only the Accept-Encoding header picks the copy.
  'GET /legal/privacy',
  'GET /legal/imprint',
  'GET /legal/terms',
]);

/**
 * Routes whose body is a file read by its own content-type parser, and checked by its bytes rather
 * than by fields (INP-5): the company logo (T27) and an expense's receipt (T50).
 */
const takesAFile = new Set([
  'PUT /api/c/:workspace/company/logo',
  'PUT /api/c/:workspace/expenses/:id/receipt',
]);

/**
 * A Zod schema that refuses fields it doesn't name: a strict object, no body at all (`noBody`),
 * or a union or pipe of them.
 */
function refusesUnknownFields(schema: unknown): boolean {
  const def = (schema as { _zod?: { def?: Record<string, unknown> } })._zod?.def;
  if (def?.type === 'object') {
    const catchall = def.catchall as { _zod?: { def?: { type?: string } } } | undefined;
    return catchall?._zod?.def?.type === 'never';
  }
  if (def?.type === 'null') return true;
  if (def?.type === 'union') return (def.options as unknown[]).every(refusesUnknownFields);
  if (def?.type === 'pipe') return refusesUnknownFields(def.in);
  return false;
}

describe('every route parses its input (INP-1, security pass 1)', () => {
  it('with a strict schema for its address, query and body; only routes that read nothing go without', () => {
    const problems: string[] = [];
    for (const route of t.app.routeInventory) {
      for (const method of route.methods.filter((m) => m !== 'HEAD')) {
        const name = `${method} ${route.url}`;
        const parts = Object.entries(route.inputs);
        if (parts.length === 0) {
          if (!takesNoInput.has(name)) problems.push(`${name}: no schema`);
          continue;
        }
        for (const [part, schema] of parts) {
          if (part === 'body' && takesAFile.has(name)) continue;
          if (!refusesUnknownFields(schema)) problems.push(`${name}: its ${part} isn't strict`);
        }
        if (route.url.includes('/:') && route.inputs.params === undefined) {
          problems.push(`${name}: no schema for its address`);
        }
        if (method !== 'GET' && route.inputs.body === undefined) {
          problems.push(`${name}: no schema for its body`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('with a limit for every text and list, and whole numbers only (security pass 3)', () => {
    // These two read their body with the schema of the company's country, once it's known.
    const byCountry: Record<string, z.core.$ZodType[]> = {
      'PUT /api/c/:workspace/company': [detailsBody.SE, detailsBody.DE],
      'PUT /api/c/:workspace/company/bank': [bankBody.SE, bankBody.DE],
    };
    const problems = t.app.routeInventory.flatMap((route) =>
      route.methods
        .filter((method) => method !== 'HEAD')
        .flatMap((method) => {
          const name = `${method} ${route.url}`;
          return Object.entries(route.inputs).flatMap(([part, schema]) => {
            if (part === 'body' && takesAFile.has(name)) return []; // measured in bytes
            const schemas =
              part === 'body' && name in byCountry ? byCountry[name] : [schema as z.core.$ZodType];
            return (schemas ?? []).flatMap((one) => withoutLimit(one, `${name} ${part}`));
          });
        }),
    );
    expect(problems).toEqual([]);
  });

  it('lists only routes that exist as taking no input', () => {
    const names = new Set(
      t.app.routeInventory.flatMap((route) => route.methods.map((m) => `${m} ${route.url}`)),
    );
    // The page routes exist only once the client is built.
    const api = [...takesNoInput].filter((name) => name.includes(' /api/'));
    expect(api.filter((name) => !names.has(name))).toEqual([]);
    expect([...takesAFile].filter((name) => !names.has(name))).toEqual([]);
  });
});

describe('every permission route, for every role (ADM-1)', () => {
  it.each(roles)('turns the %s away from each route their role doesn’t hold', async (role) => {
    for (const route of permissionRoutes().filter((r) => !can(role, r.access))) {
      for (const attempt of attempts(route)) {
        const before = t.events('access_denied').length;
        const res = await t.request(attempt.method, attempt.url, {
          cookies: [sessionOf[role]],
          payload: {},
        });
        expect([key(route), res.statusCode, codeOf(res)]).toEqual([key(route), 403, 'FORBIDDEN']);
        const logged = t.events('access_denied').slice(before).join();
        expect(logged).toContain(`"permission":"${route.access}"`);
        expect(logged).toContain(`"userId":"${people[role].id}"`);
      }
    }
  });

  it.each(roles)('lets the %s past the guard on each route their role holds', async (role) => {
    for (const route of permissionRoutes().filter((r) => can(role, r.access))) {
      for (const attempt of attempts(route)) {
        const res = await t.request(attempt.method, attempt.url, {
          cookies: [sessionOf[role]],
          payload: {},
        });
        expect([key(route), stoppedByGuard(res)]).toEqual([key(route), false]);
      }
    }
  });

  it.each(roles)('lets the %s use every route that only needs a session', async (role) => {
    const open = t.app.routeInventory.filter((route) => route.access === 'authenticated');
    expect(open.length).toBeGreaterThan(0);
    for (const route of open) {
      for (const attempt of attempts(route)) {
        const res = await t.request(attempt.method, attempt.url, {
          cookies: [sessionOf[role]],
          payload: {},
        });
        expect([key(route), stoppedByGuard(res)]).toEqual([key(route), false]);
      }
    }
  });
});

describe('someone who hangs up while they’re being refused (ADM-1)', () => {
  it('gets nothing done: an Employee can’t delete a project that way', async () => {
    const added = await t.request('POST', `/api/c/${workspace}/projects`, {
      cookies: [sessionOf.owner],
      payload: { name: 'Uteserveringen', description: null, customerId: null, memberIds: [] },
    });
    expect(added.statusCode).toBe(201);
    const { id } = added.json<{ id: string }>();
    const headers = await csrfHeaders(t.app, t.config.appOrigin, '10.41.0.1');
    const refusals = t.events('access_denied').length;
    await t.app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = t.app.server.address() as AddressInfo;
    const connected = once(t.app.server, 'connection') as Promise<[Socket]>;

    // The refusal waits for its place in the security log, which is held until they're gone.
    const other = createDatabase(testMigrateLogin());
    await other.db.transaction(async (tx) => {
      await tx.select({ id: securityEvents.id }).from(securityEvents).for('update');
      const call = httpRequest({
        host: '127.0.0.1',
        port,
        method: 'DELETE', // without a body, which would be lost with the connection
        path: `/api/c/${workspace}/projects/${id}`,
        headers: { ...headers, cookie: `${headers.cookie}; ${sessionOf.employee}` },
      });
      call.on('error', () => {}); // on purpose
      call.end();
      await vi.waitFor(() => expect(t.events('access_denied')).toHaveLength(refusals + 1));
      const [socket] = await connected;
      const gone = once(socket, 'close');
      call.destroy();
      await gone;
      await wait(250); // plenty for the route, if it ran
    });
    await other.close();

    const left = await t.db.select().from(projects).where(eq(projects.id, id));
    expect(left.map(({ name }) => name)).toEqual(['Uteserveringen']);
  });
});

describe('the admin routes (ADM-2)', () => {
  it('refuse a logged-out request, a Manager and an Employee, and an Owner without 2FA', async () => {
    for (const route of adminRoutes()) {
      for (const attempt of attempts(route)) {
        const answers = [
          await t.request(attempt.method, attempt.url, { payload: {} }),
          await t.request(attempt.method, attempt.url, {
            cookies: [sessionOf.manager],
            payload: {},
          }),
          await t.request(attempt.method, attempt.url, {
            cookies: [sessionOf.employee],
            payload: {},
          }),
        ];
        const [noMfa] = attempts(route, ownerWithoutTwoFactor.workspace).filter(
          (other) => other.method === attempt.method,
        );
        answers.push(
          await t.request(attempt.method, noMfa?.url ?? '', {
            cookies: [ownerWithoutTwoFactor.session],
            payload: {},
          }),
        );
        expect([key(route), ...answers.map((res) => [res.statusCode, codeOf(res)])]).toEqual([
          key(route),
          [401, 'UNAUTHENTICATED'],
          [403, 'FORBIDDEN'],
          [403, 'FORBIDDEN'],
          [403, 'TWO_FACTOR_REQUIRED'],
        ]);
        for (const res of answers) expect(res.headers['x-robots-tag']).toBe('noindex');
      }
    }
  });
});

describe('nobody changes their own membership (ADM-3)', () => {
  const changes = [
    ['role', { role: 'owner' }],
    ['status', { status: 'disabled' }],
    ['two-factor-reset', { language: 'en' }],
  ] as const;

  it.each(roles)('refuses the %s their own role, status and 2FA', async (role) => {
    if (role === 'owner') await t.reauthenticate(workspace, sessionOf.owner, people.owner);
    for (const [change, payload] of changes) {
      const res = await t.request(
        'POST',
        `/api/c/${workspace}/members/${membershipOf[role]}/${change}`,
        { cookies: [sessionOf[role]], payload },
      );
      expect([change, res.statusCode, codeOf(res)]).toEqual([
        change,
        403,
        role === 'owner' ? 'CANNOT_CHANGE_OWN' : 'FORBIDDEN',
      ]);
    }
    const [row] = await t.db
      .select()
      .from(memberships)
      .where(eq(memberships.id, membershipOf[role]));
    expect(row).toMatchObject({ role, status: 'active' });
    const [person] = await t.db
      .select({ on: users.twoFactorEnabled })
      .from(users)
      .where(eq(users.id, people[role].id));
    expect(person?.on).toBe(true);
  });
});

describe('the destructive actions (ADM-2)', () => {
  it('ask an Owner for a code first, and change nothing without one', async () => {
    // A fresh sign-in: the code it took doesn't count as confirming one for an action.
    const session = await t.signIn(workspace, people.owner);
    const destructive = [
      ['members/:manager/role', { role: 'employee' }],
      ['members/:manager/status', { status: 'disabled' }],
      ['members/:employee/two-factor-reset', { language: 'en' }],
      ['invitations', { email: 'nils@nordvik-lund.example', role: 'owner', language: 'en' }],
      ['two-factor/backup-codes', undefined], // no body, as the page sends it
      [`invoices/${randomUUID()}/cancel`, { updatedAt: '2027-01-13T09:00:00.000Z' }],
    ] as const;
    for (const [path, payload] of destructive) {
      const url = `/api/c/${workspace}/${path}`
        .replace(':manager', membershipOf.manager)
        .replace(':employee', membershipOf.employee);
      const res = await t.request('POST', url, { cookies: [session], payload });
      expect([path, res.statusCode, codeOf(res)]).toEqual([path, 403, 'REAUTH_REQUIRED']);
    }
    const rows = await t.db.select().from(memberships);
    expect(rows.map((row) => [row.role, row.status]).sort()).toEqual(
      [
        ['employee', 'active'],
        ['manager', 'active'],
        ['owner', 'active'],
        ['owner', 'active'],
      ].sort(),
    );
    expect(await t.db.select().from(twoFactors)).toHaveLength(3);
    expect(t.mailer.sent).toEqual([]);
  });
});
