// LOG-1: a security event says who did it, once the session check knows. LOG-2: emails in logs are
// masked.
import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { logSecurityEvent, maskEmail, setSecurityActor } from './events.ts';

/** A request whose log keeps what it's given. */
function fakeRequest() {
  const logged: Record<string, unknown>[] = [];
  const request = {
    url: '/api/c/nordvik-lund/members?x=1',
    method: 'POST',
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
