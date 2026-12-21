import { describe, expect, it } from 'vitest';
import { erasureHref } from './paths.ts';

describe('the deletion page’s address', () => {
  it('sits under the members page, by the membership’s ID', () => {
    expect(erasureHref('nordvik-lund', '3f2a9c1e-0000-4000-8000-000000000000')).toBe(
      '/c/nordvik-lund/settings/members/3f2a9c1e-0000-4000-8000-000000000000/delete',
    );
  });
});
