// Deny by default (SPEC-platform §5.2, ADM-1 groundwork): routes must declare access, and
// anything that isn't public answers 401 until identity exists.
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setImmediate as nextTurn } from 'node:timers/promises';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { loadConfig } from '../config/env.ts';
import {
  registerAccessGuard,
  requireAccessDeclarations,
  type Authenticate,
  type Authorize,
  type RouteAccess,
} from './access.ts';
import { sendError } from './errors.ts';

const config = loadConfig({ NODE_ENV: 'test' });
let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function registerAndStart(register: (app: FastifyInstance) => void): Promise<void> {
  app = await buildApp(config);
  register(app);
  await app.ready();
}

describe('access declarations', () => {
  it('refuses to start when a route has no access declaration', async () => {
    await expect(
      registerAndStart((a) => a.get('/api/test/forgotten', () => ({ leaked: true }))),
    ).rejects.toThrow(/must declare config\.access/);
  });

  it.each(['', 'everyone', 'Customers:Read', 'customers', 'customers:read:all'])(
    'refuses an invalid access value %j',
    async (access) => {
      await expect(
        registerAndStart((a) =>
          a.get('/api/test/odd', { config: { access: access as RouteAccess } }, () => ({})),
        ),
      ).rejects.toThrow(/must declare config\.access/);
    },
  );
});

describe('route inventory', () => {
  // Route sweeps (TEN-1 now, ADM-1 in T23) go through every route, so the app keeps a list of them.
  it('lists every route with its methods and access', async () => {
    await registerAndStart((a) => {
      a.get('/api/test/listed', { config: { access: 'customers:read' } }, () => ({}));
      a.route({
        method: ['PUT', 'PATCH'],
        url: '/api/test/listed/:id',
        config: { access: 'customers:write' },
        handler: () => ({}),
      });
    });
    expect(app!.routeInventory).toEqual(
      expect.arrayContaining([
        { methods: ['GET'], url: '/api/health', access: 'public', inputs: {} },
        { methods: ['GET'], url: '/api/test/listed', access: 'customers:read', inputs: {} },
        {
          methods: ['PUT', 'PATCH'],
          url: '/api/test/listed/:id',
          access: 'customers:write',
          inputs: {},
        },
      ]),
    );
  });

  it('can’t be changed from outside', async () => {
    await registerAndStart(() => undefined);
    expect(() => (app!.routeInventory as unknown[]).push({})).toThrow(TypeError);
  });
});

describe('deny by default', () => {
  it.each(['two-factor-setup', 'authenticated', 'customers:read'] as const)(
    'a route with access %s answers 401 before identity exists',
    async (access) => {
      let handlerRan = false;
      await registerAndStart((a) =>
        a.get('/api/test/private', { config: { access } }, () => {
          handlerRan = true;
          return { secret: 'data' };
        }),
      );
      const res = await app!.inject({ method: 'GET', url: '/api/test/private' });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
      expect(res.body).not.toContain('data');
      expect(handlerRan).toBe(false);
      // The 401 still carries the request ID and security headers.
      expect(res.headers['x-request-id']).toBeDefined();
      expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    },
  );

  it('public routes still work, and unknown routes are still 404', async () => {
    await registerAndStart(() => undefined);
    expect((await app!.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
    expect((await app!.inject({ method: 'GET', url: '/api/nope' })).statusCode).toBe(404);
    expect((await app!.inject({ method: 'DELETE', url: '/api/nope' })).statusCode).toBe(404);
  });
});

describe('with a session check (identity, T19)', () => {
  async function startWith(authenticate: Authenticate, access: RouteAccess, authorize?: Authorize) {
    const bare = Fastify();
    requireAccessDeclarations(bare);
    registerAccessGuard(bare, authenticate, authorize);
    let handlerRan = false;
    bare.get('/api/test/private', { config: { access } }, () => {
      handlerRan = true;
      return { secret: 'data' };
    });
    bare.get('/api/test/open', { config: { access: 'public' } }, () => ({ open: true }));
    await bare.ready();
    return { bare, ran: () => handlerRan };
  }

  it.each(['authenticated', 'two-factor-setup'] as const)(
    'lets a %s route through when the check passes',
    async (access) => {
      const { bare, ran } = await startWith(() => Promise.resolve(true), access);
      expect((await bare.inject({ method: 'GET', url: '/api/test/private' })).statusCode).toBe(200);
      expect(ran()).toBe(true);
      await bare.close();
    },
  );

  it('keeps the check’s own answer when it refuses', async () => {
    const { bare, ran } = await startWith(async (_request, reply) => {
      await reply.code(401).send({ refused: true });
      return false;
    }, 'authenticated');
    const res = await bare.inject({ method: 'GET', url: '/api/test/private' });
    expect([res.statusCode, res.json()]).toEqual([401, { refused: true }]);
    expect(ran()).toBe(false);
    await bare.close();
  });

  it('refuses every permission with 403 when nothing grants permissions', async () => {
    const { bare, ran } = await startWith(() => Promise.resolve(true), 'customers:read');
    const res = await bare.inject({ method: 'GET', url: '/api/test/private' });
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toContain('data');
    expect(ran()).toBe(false);
    await bare.close();
  });

  it('lets a permission route through only when the role holds it (T21)', async () => {
    const asked: string[] = [];
    const authorize: Authorize = (_request, permission) => {
      asked.push(permission);
      return permission === 'members:manage';
    };
    const granted = await startWith(() => Promise.resolve(true), 'members:manage', authorize);
    expect(
      (await granted.bare.inject({ method: 'GET', url: '/api/test/private' })).statusCode,
    ).toBe(200);
    expect(granted.ran()).toBe(true);
    await granted.bare.close();

    const refused = await startWith(() => Promise.resolve(true), 'customers:read', authorize);
    const res = await refused.bare.inject({ method: 'GET', url: '/api/test/private' });
    expect([res.statusCode, res.json()]).toMatchObject([403, { error: { code: 'FORBIDDEN' } }]);
    expect(refused.ran()).toBe(false);
    expect(asked).toEqual(['members:manage', 'customers:read']);
    await refused.bare.close();
  });

  it('never asks about permissions when the session check refuses', async () => {
    let asked = 0;
    const { bare } = await startWith(
      async (_request, reply) => {
        await reply.code(401).send({ refused: true });
        return false;
      },
      'members:manage',
      () => {
        asked += 1;
        return true;
      },
    );
    expect((await bare.inject({ method: 'GET', url: '/api/test/private' })).statusCode).toBe(401);
    expect(asked).toBe(0);
    await bare.close();
  });

  it('never runs the check for public routes', async () => {
    let checked = 0;
    const { bare } = await startWith(() => {
      checked += 1;
      return Promise.resolve(true);
    }, 'authenticated');
    expect((await bare.inject({ method: 'GET', url: '/api/test/open' })).statusCode).toBe(200);
    expect(checked).toBe(0);
    await bare.close();
  });
});

// Refusals wait for their security event before they go out (T24). Fastify calls an answer sent once
// it's written, so a caller who hangs up before that must not get the route run after all.
describe('when the caller hangs up while they’re being refused', () => {
  it.each<[string, Authenticate | undefined, Authorize | undefined]>([
    ['without a session check', undefined, undefined],
    [
      'by the session check',
      async (request, reply) => {
        await sendError(request, reply, 401);
        return false;
      },
      () => true,
    ],
    ['by their role', () => Promise.resolve(true), () => false],
  ])('never runs the route: refused %s', async (_name, authenticate, authorize) => {
    let ran = 0;
    let refusing = () => {};
    let finish = () => {};
    const beingRefused = new Promise<void>((resolve) => (refusing = resolve));
    const eventStored = new Promise<void>((resolve) => (finish = resolve));
    app = Fastify();
    let gone: Promise<unknown> = Promise.resolve();
    app.addHook('onSend', async (_request, reply, payload) => {
      gone = once(reply.raw, 'close');
      refusing();
      await eventStored;
      return payload;
    });
    registerAccessGuard(app, authenticate, authorize);
    app.post('/api/test/pay', { config: { access: 'expenses:approve' } }, () => {
      ran += 1;
      return {};
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.server.address() as AddressInfo;

    const call = httpRequest({ host: '127.0.0.1', port, path: '/api/test/pay', method: 'POST' });
    call.on('error', () => {}); // it hangs up on purpose
    call.end();
    await beingRefused;
    call.destroy();
    await gone;
    for (let turn = 0; turn < 5; turn += 1) await nextTurn();
    finish();
    for (let turn = 0; turn < 5; turn += 1) await nextTurn();
    expect(ran).toBe(0);
  });
});
