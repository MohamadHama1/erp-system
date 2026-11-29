// LOG-2: emails in logs are masked.
import { describe, expect, it } from 'vitest';
import { maskEmail } from './events.ts';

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
