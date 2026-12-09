// Deny by default (SPEC-platform §5.2, ADM-1 groundwork): routes must declare access, and
// anything that isn't public answers 401 until identity exists.
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { loadConfig } from '../config/env.ts';
import type { RouteAccess } from './access.ts';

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
        { methods: ['GET'], url: '/api/health', access: 'public' },
        { methods: ['GET'], url: '/api/test/listed', access: 'customers:read' },
        { methods: ['PUT', 'PATCH'], url: '/api/test/listed/:id', access: 'customers:write' },
      ]),
    );
  });

  it('can’t be changed from outside', async () => {
    await registerAndStart(() => undefined);
    expect(() => (app!.routeInventory as unknown[]).push({})).toThrow(TypeError);
  });
});

describe('deny by default', () => {
  it.each(['authenticated', 'customers:read'] as const)(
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
