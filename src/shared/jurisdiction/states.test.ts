import { describe, expect, it } from 'vitest';
import { germanStates } from './holidays.ts';
import { germanStateNames } from './states.ts';

describe('germanStateNames', () => {
  it('names every state the holiday rules know, and no other', () => {
    expect(Object.keys(germanStateNames).sort()).toEqual([...germanStates].sort());
    expect(new Set(Object.values(germanStateNames)).size).toBe(16);
  });
});
