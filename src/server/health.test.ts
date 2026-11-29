// /api/health without a real database: ok, 503 on failure, 503 on a hanging database (§5.7).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, healthCheckTimeoutMs } from './app.ts';
import { loadConfig } from './config/env.ts';

const config = loadConfig({ NODE_ENV: 'test' });

afterEach(() => {
  vi.useRealTimers();
});

describe('/api/health', () => {
  it('answers ok when the database answers', async () => {
    const app = await buildApp(config, { database: { ping: () => Promise.resolve() } });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    await app.close();
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('answers 503 without details when the database fails', async () => {
    const app = await buildApp(config, {
      database: {
        ping: () => Promise.reject(new Error('Access denied for user erp_app@localhost')),
      },
    });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    await app.close();
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 'unavailable' });
    expect(res.body).not.toContain('erp_app');
  });

  it('answers 503 when the database hangs, instead of waiting forever', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const app = await buildApp(config, { database: { ping: () => new Promise<void>(() => {}) } });
    const pending = app.inject({ method: 'GET', url: '/api/health' });
    await vi.advanceTimersByTimeAsync(healthCheckTimeoutMs + 1);
    const res = await pending;
    await app.close();
    expect(res.statusCode).toBe(503);
  });
});
