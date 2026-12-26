// Deleting a member permanently (SPEC-privacy §6, T28), at
// /c/<workspace>/settings/members/<member id>/delete, opened from the members page. The Owner types
// the member's email to confirm. What's still open with them comes first: their expenses that wait are
// deleted too, and nobody can see any more who gets the money for the approved ones (SPEC-finance §10).
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { ErasurePreview } from '../../../shared/privacy/api.ts';
import { expenseQueryOf, everything } from '../finance/expense-view.ts';
import { expensesHref } from '../finance/paths.ts';
import { membersHref } from '../identity/paths.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { ErasureFlow } from './ErasureFlow.tsx';

function OpenExpenses({ preview: { name, expenses } }: { preview: ErasurePreview }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { workspace = '', memberId = '' } = useParams();
  const id = useId();
  const { waiting, toPayBack } = expenses;
  if (waiting === 0 && toPayBack === 0) return null;
  const number = new Intl.NumberFormat(language);
  const theirs = expenseQueryOf({ ...everything, person: memberId }, true);
  return (
    <section className="card members-card" aria-labelledby={id}>
      <h3 id={id} className="members-card-title">
        {t('privacy.erase.expenses.title')}
      </h3>
      {waiting > 0 && (
        <p className="members-card-intro">
          {t('privacy.erase.expenses.waiting', { total: number.format(waiting), name })}
        </p>
      )}
      {toPayBack > 0 && (
        <p className="members-card-intro">
          {t('privacy.erase.expenses.owed', { total: number.format(toPayBack) })}
        </p>
      )}
      <Link to={expensesHref(workspace, theirs)} className="text-link">
        {t('privacy.erase.expenses.show')}
      </Link>
    </section>
  );
}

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
        extra: (preview) => <OpenExpenses preview={preview} />,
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
