import { describe, expect, it } from 'vitest';
import { projectQueryOf, projectViewOf } from './project-view.ts';

describe('the project list in the address', () => {
  it('starts with the active projects, and writes only what differs', () => {
    expect(projectViewOf('')).toEqual({ status: 'active', page: 1 });
    expect(projectQueryOf({ status: 'active', page: 1 })).toBe('');
    expect(projectQueryOf({ status: 'done', page: 1 })).toBe('?status=done');
    expect(projectQueryOf({ status: 'archived', page: 3 })).toBe('?status=archived&page=3');
  });

  it('reads back every view it writes', () => {
    for (const status of ['active', 'done', 'archived'] as const) {
      for (const page of [1, 2, 9999]) {
        expect(projectViewOf(projectQueryOf({ status, page }))).toEqual({ status, page });
      }
    }
  });

  it('falls back to the plain list for anything it doesn’t know', () => {
    for (const query of ['?status=everything', '?page=0', '?page=-1', '?page=1.5', '?page=10000']) {
      expect([query, projectViewOf(query)]).toEqual([query, { status: 'active', page: 1 }]);
    }
  });
});
