// Deleting a member permanently (SPEC-privacy §6, T28), at
// /c/<workspace>/settings/members/<member id>/delete, opened from the members page. The Owner types
// the member's email to confirm.
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { ErasurePreview } from '../../../shared/privacy/api.ts';
import { membersHref } from '../identity/paths.ts';
import { useSession } from '../identity/session.tsx';
import { ErasureFlow } from './ErasureFlow.tsx';

export default function ErasurePage() {
  const { t } = useTranslation();
  const { session } = useSession();
  const { workspace = '', memberId = '' } = useParams();
  const company = session.workspace.name;
  return (
    <ErasureFlow<ErasurePreview>
      subject={{
        path: `/privacy/members/${encodeURIComponent(memberId)}`,
        exported: (language) => ({ scope: 'member', memberId, language }),
        list: membersHref(workspace),
        typed: {
          type: 'email',
          maxLength: 254,
          expected: (preview) => preview.email,
          matches: (typed, preview) => typed.trim().toLowerCase() === preview.email.toLowerCase(),
          body: (email) => ({ email }),
        },
        detail: (preview) => preview.email,
        texts: {
          titleLoading: t('privacy.erase.titleLoading'),
          back: t('privacy.erase.back'),
          intro: t('privacy.erase.intro', { company }),
          forbiddenTitle: t('identity.members.ownerOnlyTitle'),
          forbidden: t('identity.members.ownerOnlyBody', { company }),
          own: t('privacy.erase.own', { company }),
          gone: t('privacy.erase.gone'),
          loadFailed: t('privacy.erase.loadFailed'),
          // Their leave goes too, and payroll may still need the days (SPEC-staff §10).
          exportWhy: t('privacy.erase.exportWhy'),
          confirmIntro: (name) => t('privacy.erase.confirmIntro', { name }),
          typeLabel: t('privacy.erase.typeLabel'),
          mismatch: t('privacy.erase.mismatch'),
        },
      }}
    />
  );
}
