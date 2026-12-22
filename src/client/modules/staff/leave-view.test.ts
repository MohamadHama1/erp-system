import { describe, expect, it } from 'vitest';
import { leaveQueryOf, leaveViewOf, pageInstead } from './leave-view.ts';

describe('the Leave tab’s address', () => {
  it('keeps only what differs from the plain list', () => {
    expect(leaveQueryOf({ whose: 'team', status: null, page: 1 })).toBe('');
    expect(leaveQueryOf({ whose: 'mine', status: 'approved', page: 3 })).toBe(
      '?view=mine&status=approved&page=3',
    );
  });

  it('reads back what it wrote', () => {
    const view = { whose: 'mine', status: 'rejected', page: 2 } as const;
    expect(leaveViewOf(leaveQueryOf(view))).toEqual(view);
  });

  it('falls back to the plain list for anything it doesn’t know', () => {
    for (const query of ['', '?view=all&status=sick&page=0', '?page=1.5', '?page=x&type=sick']) {
      expect(leaveViewOf(query)).toEqual({ whose: 'team', status: null, page: 1 });
    }
  });
});

describe('a page that isn’t there', () => {
  it('goes to the last one', () => {
    expect(pageInstead({ page: 3, total: 40 }, 3)).toBe(2);
    expect(pageInstead({ page: 2, total: 0 }, 2)).toBe(1);
    expect(pageInstead({ page: 2, total: 21 }, 2)).toBeUndefined();
    expect(pageInstead({ page: 1, total: 0 }, 1)).toBeUndefined();
  });

  it('never goes by the total of the list before, such as after the back button', () => {
    expect(pageInstead({ page: 1, total: 1 }, 3)).toBeUndefined();
  });
});
