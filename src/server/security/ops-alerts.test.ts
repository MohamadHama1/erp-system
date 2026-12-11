// The operator's alerts (LOG-3, T24): 20 refused sign-ins from one IP in 5 minutes, or 10 server
// errors in 5 minutes, email OPS_ALERT_EMAIL at most once an hour, and always reach the app log.
import { Writable } from 'node:stream';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { loggerOptions } from '../logger.ts';
import { memoryMailer } from '../mail/mailer.ts';
import {
  attachSecurityLog,
  logSecurityEvent,
  setSecurityActor,
  type SecurityEventRecord,
} from './events.ts';
import { isRefusedSignIn, opsQuietMs, opsWindowMs, registerOpsAlerts } from './ops-alerts.ts';

const minute = 60_000;

/** `to` is OPS_ALERT_EMAIL: an address, or undefined for none. */
async function opsApp(to: string | undefined) {
  const mailer = memoryMailer();
  const clock = { now: Date.UTC(2026, 11, 11, 12, 0, 0) };
  const logLines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const app: FastifyInstance = Fastify({ logger: { ...loggerOptions('info'), stream } });
  const stored: SecurityEventRecord[] = [];
  app.addHook('onRequest', (request, _reply, done) => {
    attachSecurityLog(request, (record) => stored.push(record));
    done();
  });
  registerOpsAlerts(app, { to, mailer, now: () => new Date(clock.now) });
  app.post<{ Params: { event: string } }>('/refuse/:event', (request, reply) => {
    const { event } = request.params;
    if (event.startsWith('limit-')) {
      logSecurityEvent(request, 'rate_limit_exceeded', 'blocked', { limit: event.slice(6) });
    } else {
      logSecurityEvent(request, event as 'login_failed', 'failed');
    }
    return reply.send({});
  });
  app.get<{ Querystring: { status?: string; signedIn?: string } }>(
    '/answer',
    async (request, reply) => {
      if (request.query.signedIn !== undefined) {
        setSecurityActor(request, { userId: 'u-1', companyId: 'c-1' });
      }
      return reply.code(Number(request.query.status ?? 200)).send({});
    },
  );
  await app.ready();
  const refuse = (event: string, ip = '203.0.113.9') =>
    app.inject({ method: 'POST', url: `/refuse/${event}`, remoteAddress: ip });
  const answer = (status: number, signedIn = false) =>
    app.inject({ method: 'GET', url: `/answer?status=${status}${signedIn ? '&signedIn=1' : ''}` });
  const opsLines = () => logLines.filter((line) => line.includes('"opsAlert"'));
  return { app, mailer, clock, stored, refuse, answer, opsLines };
}

let current: FastifyInstance | undefined;
afterEach(async () => {
  await current?.close();
  current = undefined;
});

/** `to`: OPS_ALERT_EMAIL, or null for none. */
async function start(to: string | null = 'ops@erp.example.com') {
  const t = await opsApp(to ?? undefined);
  current = t.app;
  return t;
}

describe('isRefusedSignIn', () => {
  it('counts a wrong password or code and the sign-in limits, and nothing else', () => {
    const check = (event: SecurityEventRecord['event'], details = {}) =>
      isRefusedSignIn({ event, details });
    expect(check('login_failed')).toBe(true);
    expect(check('login_throttled')).toBe(true);
    expect(check('two_factor_failed')).toBe(true);
    expect(check('rate_limit_exceeded', { limit: 'sign-in' })).toBe(true);
    expect(check('rate_limit_exceeded', { limit: 'sign-in-2fa' })).toBe(true);
    expect(check('rate_limit_exceeded', { limit: 'general' })).toBe(false);
    expect(check('rate_limit_exceeded', { limit: 'password-reset' })).toBe(false);
    expect(check('rate_limit_exceeded')).toBe(false);
    expect(check('reauth_failed')).toBe(false);
    expect(check('access_denied')).toBe(false);
    expect(check('login_succeeded')).toBe(false);
  });
});

describe('refused sign-ins from one IP', () => {
  it('email the operator at the 20th in 5 minutes, naming the IP, and log it as alert_sent', async () => {
    const t = await start();
    for (let i = 0; i < 19; i += 1)
      await t.refuse(i % 2 === 0 ? 'login_failed' : 'two_factor_failed');
    expect(t.mailer.sent).toEqual([]);
    await t.refuse('limit-sign-in');
    expect(t.mailer.sent).toHaveLength(1);
    expect(t.mailer.sent[0]).toMatchObject({
      to: 'ops@erp.example.com',
      subject: 'ERP System: many refused sign-ins from one address',
    });
    expect(t.mailer.sent[0]?.text).toContain(
      '20 sign-ins from 203.0.113.9 were refused in the last 5 minutes',
    );
    expect(t.opsLines()).toHaveLength(1);
    const sent = t.stored.filter((record) => record.event === 'alert_sent');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      companyId: null,
      ip: '203.0.113.9',
      details: { alert: 'ops-sign-ins', email: 'o***@erp.example.com' },
    });
  });

  it('count each IP on its own', async () => {
    const t = await start();
    for (let i = 0; i < 19; i += 1) await t.refuse('login_failed', '203.0.113.1');
    for (let i = 0; i < 19; i += 1) await t.refuse('login_failed', '203.0.113.2');
    expect(t.mailer.sent).toEqual([]);
    await t.refuse('login_failed', '203.0.113.2');
    expect(t.mailer.sent.map((m) => m.text.includes('203.0.113.2'))).toEqual([true]);
  });

  it("don't alert when they're spread over more than 5 minutes", async () => {
    const t = await start();
    for (let i = 0; i < 19; i += 1) await t.refuse('login_failed');
    t.clock.now += opsWindowMs;
    await t.refuse('login_failed');
    expect(t.mailer.sent).toEqual([]);
  });

  it("don't count other refusals: the general limit, a wrong code when signed in", async () => {
    const t = await start();
    for (let i = 0; i < 30; i += 1) await t.refuse(i % 2 === 0 ? 'limit-general' : 'reauth_failed');
    expect(t.mailer.sent).toEqual([]);
    expect(t.opsLines()).toEqual([]);
  });

  it('alert at most once an hour per IP, however long it goes on', async () => {
    const t = await start();
    for (let window = 0; window < 12; window += 1) {
      for (let i = 0; i < 25; i += 1) await t.refuse('login_failed');
      t.clock.now += opsWindowMs;
    }
    expect(t.mailer.sent).toHaveLength(1); // 12 windows of 5 minutes: one hour
    for (let i = 0; i < 20; i += 1) await t.refuse('login_failed');
    expect(t.mailer.sent).toHaveLength(2);
  });
});

describe('server errors', () => {
  it('email the operator at the 10th 5xx in 5 minutes; 4xx answers do not count', async () => {
    const t = await start();
    for (let i = 0; i < 20; i += 1) await t.answer(i % 2 === 0 ? 404 : 429);
    for (let i = 0; i < 9; i += 1) await t.answer(i % 2 === 0 ? 500 : 503);
    expect(t.mailer.sent).toEqual([]);
    await t.answer(502);
    expect(t.mailer.sent).toHaveLength(1);
    expect(t.mailer.sent[0]).toMatchObject({
      to: 'ops@erp.example.com',
      subject: 'ERP System: server errors',
    });
    expect(t.mailer.sent[0]?.text).toContain(
      '10 requests with an error (5xx) in the last 5 minutes',
    );
  });

  it("is never a company's event, even when the answer was to someone signed in", async () => {
    const t = await start();
    for (let i = 0; i < 10; i += 1) await t.answer(500, true);
    const sent = t.stored.filter((record) => record.event === 'alert_sent');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      companyId: null,
      details: { alert: 'ops-errors', email: 'o***@erp.example.com' },
    });
  });

  it('alert at most once an hour', async () => {
    const t = await start();
    for (let i = 0; i < 10; i += 1) await t.answer(500);
    t.clock.now += opsWindowMs;
    for (let i = 0; i < 10; i += 1) await t.answer(500);
    t.clock.now += opsQuietMs - opsWindowMs - minute;
    for (let i = 0; i < 10; i += 1) await t.answer(500);
    expect(t.mailer.sent).toHaveLength(1);
    t.clock.now += minute;
    for (let i = 0; i < 10; i += 1) await t.answer(500);
    expect(t.mailer.sent).toHaveLength(2);
  });
});

describe('without OPS_ALERT_EMAIL', () => {
  it('alerts go to the app log only', async () => {
    const t = await start(null);
    for (let i = 0; i < 20; i += 1) await t.refuse('login_failed');
    for (let i = 0; i < 10; i += 1) await t.answer(500);
    expect(t.mailer.sent).toEqual([]);
    expect(t.stored.filter((record) => record.event === 'alert_sent')).toEqual([]);
    const lines = t.opsLines();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('"opsAlert":"ops-sign-ins"');
    expect(lines[1]).toContain('"opsAlert":"ops-errors"');
  });
});
