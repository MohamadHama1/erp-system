import { describe, expect, it } from 'vitest';
import { cn } from './cn.ts';

describe('cn', () => {
  it('joins classes and drops falsy ones', () => {
    expect(cn('a', false, undefined, 'b', { c: true, d: false })).toBe('a b c');
  });

  it('keeps the last of two conflicting utilities', () => {
    expect(cn('p-2', 'p-4')).toBe('p-4');
    expect(cn('rounded-card', 'rounded-control')).toBe('rounded-control');
  });

  it('treats design-token font sizes as sizes, not colours', () => {
    expect(cn('text-h1', 'text-muted-foreground')).toBe('text-h1 text-muted-foreground');
    expect(cn('text-h2', 'text-h1')).toBe('text-h1');
  });
});
