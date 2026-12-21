import { describe, expect, it } from 'vitest';
import { erasureHref, mailtoOf, privacyNoticeHref } from './paths.ts';

describe('the deletion page’s address', () => {
  it('sits under the members page, by the membership’s ID', () => {
    expect(erasureHref('nordvik-lund', '3f2a9c1e-0000-4000-8000-000000000000')).toBe(
      '/c/nordvik-lund/settings/members/3f2a9c1e-0000-4000-8000-000000000000/delete',
    );
  });
});

describe('the staff privacy notice’s links (T29)', () => {
  it('lives at /c/<workspace>/privacy', () => {
    expect(privacyNoticeHref('nordvik-lund')).toBe('/c/nordvik-lund/privacy');
  });

  it('writes the privacy contact into a mailto: link that can’t add a subject or another address', () => {
    expect(mailtoOf('integritet@nordvik-lund.example')).toBe(
      'mailto:integritet@nordvik-lund.example',
    );
    expect(mailtoOf('o’neil&co?cc=x@example.com')).toBe(
      'mailto:o%E2%80%99neil%26co%3Fcc%3Dx@example.com',
    );
  });
});
