// What the company details don't give the staff privacy notice yet (SPEC-privacy §8.2, T29), for
// the note Owners see above it. Each is a key of privacy.notice in the app's translations.
import type { StaffNotice } from '../../../shared/privacy/notice.ts';

export type NoticeGap = 'missingAddress' | 'missingContact' | 'missingState';

export function missingFrom(notice: StaffNotice): NoticeGap[] {
  const missing: NoticeGap[] = [];
  if (notice.company.address.length === 0) missing.push('missingAddress');
  if (notice.company.privacyContact === null) missing.push('missingContact');
  // Only a German company without its federal state has no authority (IMY is Sweden's).
  if (notice.authority === null) missing.push('missingState');
  return missing;
}
