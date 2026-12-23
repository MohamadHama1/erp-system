import { describe, expect, it } from 'vitest';
import { pageInstead } from './pages.ts';

describe('a page past the end', () => {
  it('goes to the last page there is, once the list is the one asked for', () => {
    expect(pageInstead({ page: 3, total: 60 }, 3, 50)).toBe(2);
    expect(pageInstead({ page: 2, total: 0 }, 2, 50)).toBe(1);
    expect(pageInstead({ page: 2, total: 51 }, 2, 50)).toBeUndefined();
    // Still the page they came from.
    expect(pageInstead({ page: 1, total: 10 }, 3, 50)).toBeUndefined();
  });
});
