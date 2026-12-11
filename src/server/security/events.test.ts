// LOG-1: a security event says who did it, once the session check knows, and every event is
// triggered by a test somewhere. LOG-2: emails in logs are masked, and only allowlisted details are
// kept.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import {
  attachSecurityLog,
  cleanDetails,
  logSecurityEvent,
  maskEmail,
  securityEventNames,
  setSecurityActor,
  type SecurityDetails,
  type SecurityEventRecord,
} from './events.ts';

/** A request whose log keeps what it's given. */
function fakeRequest() {
  const logged: Record<string, unknown>[] = [];
  const request = {
    url: '/api/c/nordvik-lund/members?x=1',
    method: 'POST',
    id: 'req-1',
    ip: '203.0.113.7',
    headers: { 'user-agent': 'test' },
    log: { warn: (fields: Record<string, unknown>) => logged.push(fields) },
  } as unknown as FastifyRequest;
  return { request, logged };
}

describe('logSecurityEvent', () => {
  it('says who did it once the session check has set them', () => {
    const { request, logged } = fakeRequest();
    logSecurityEvent(request, 'access_denied', 'blocked', { permission: 'members:manage' });
    setSecurityActor(request, { userId: 'u-1', companyId: 'c-1' });
    logSecurityEvent(request, 'access_denied', 'blocked', { permission: 'members:manage' });
    expect(logged[0]).not.toHaveProperty('userId');
    expect(logged[1]).toMatchObject({
      securityEvent: 'access_denied',
      outcome: 'blocked',
      path: '/api/c/nordvik-lund/members',
      permission: 'members:manage',
      userId: 'u-1',
      companyId: 'c-1',
    });
  });

  it('keeps the details the event gives over the person signed in', () => {
    const { request, logged } = fakeRequest();
    setSecurityActor(request, { userId: 'u-1', companyId: 'c-1' });
    logSecurityEvent(request, 'role_changed', 'succeeded', { userId: 'u-1', memberId: 'u-2' });
    expect(logged[0]).toMatchObject({ userId: 'u-1', companyId: 'c-1', memberId: 'u-2' });
  });

  it('keeps each request’s person to that request', () => {
    const one = fakeRequest();
    const two = fakeRequest();
    setSecurityActor(one.request, { userId: 'u-1', companyId: 'c-1' });
    logSecurityEvent(two.request, 'access_denied', 'blocked');
    expect(two.logged[0]).not.toHaveProperty('userId');
  });
});

describe('maskEmail', () => {
  it.each([
    ['anna.berg@example.com', 'a***@example.com'],
    ['m@domain.com', 'm***@domain.com'],
    ['first@sub.example.co.uk', 'f***@sub.example.co.uk'],
  ])('masks %s as %s', (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });

  it.each(['', 'no-at-sign', '@example.com', 'anna@'])('turns %j into ***', (value) => {
    expect(maskEmail(value)).toBe('***');
  });
});

describe('details (LOG-2)', () => {
  it('keeps only allowlisted keys, masks emails again and cuts text at 100 characters', () => {
    const given = {
      email: 'anna.berg@example.com',
      reason: 'r'.repeat(150),
      failures: 5,
      password: 'not-kept',
      token: 'not-kept',
      cookie: 'not-kept',
      nested: { a: 1 },
      notANumber: Number.NaN,
    } as unknown as SecurityDetails;
    expect(cleanDetails(given)).toEqual({
      email: 'a***@example.com',
      reason: 'r'.repeat(100),
      failures: 5,
    });
  });

  it('leaves an already masked email as it is', () => {
    expect(cleanDetails({ email: 'a***@example.com' })).toEqual({ email: 'a***@example.com' });
    expect(cleanDetails({ email: '***' })).toEqual({ email: '***' });
  });

  it('drops values that are neither text nor a finite number', () => {
    const given = {
      reason: null,
      failures: Number.POSITIVE_INFINITY,
    } as unknown as SecurityDetails;
    expect(cleanDetails(given)).toEqual({});
  });

  it('applies the same cleaning to the log line and the stored row', () => {
    const { request, logged } = fakeRequest();
    const rows: SecurityEventRecord[] = [];
    attachSecurityLog(request, (row) => rows.push(row));
    setSecurityActor(request, { userId: 'u-1', companyId: 'c-1' });
    logSecurityEvent(request, 'role_changed', 'succeeded', {
      memberId: 'u-2',
      from: 'employee',
      to: 'owner',
      secret: 'not-kept',
    } as SecurityDetails);
    expect(logged[0]).toMatchObject({ userId: 'u-1', companyId: 'c-1', memberId: 'u-2' });
    expect(logged[0]).not.toHaveProperty('secret');
    expect(rows).toEqual([
      {
        event: 'role_changed',
        outcome: 'succeeded',
        companyId: 'c-1',
        userId: 'u-1',
        targetUserId: 'u-2',
        ip: '203.0.113.7',
        userAgent: 'test',
        requestId: 'req-1',
        method: 'POST',
        path: '/api/c/nordvik-lund/members',
        details: { from: 'employee', to: 'owner' },
      },
    ]);
  });
});

describe('every event is tested (LOG-1)', () => {
  let cached: string | undefined;
  /** Every test file's text, from src, tests and e2e, read once. */
  function allTests(): string {
    if (cached !== undefined) return cached;
    const texts: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory() && entry.name !== 'node_modules') walk(path);
        else if (/\.(test|spec)\.ts$/.test(entry.name) && !path.endsWith('events.test.ts')) {
          texts.push(readFileSync(path, 'utf8'));
        }
      }
    };
    for (const dir of ['src', 'tests', 'e2e']) walk(dir);
    cached = texts.join('\n');
    return cached;
  }

  it.each(securityEventNames.map((name) => [name]))('%s is triggered by a test', (name) => {
    const named = new RegExp(`['"\`]${name}['"\`]`).test(allTests());
    expect(named, `no test names the event ${name}`).toBe(true);
  });
});
