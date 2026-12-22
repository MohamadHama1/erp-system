// Deleting a customer permanently (SPEC-customers §7, T32), at
// /c/<workspace>/customers/<id>/delete, opened from the customer's page. The Owner types the
// customer's name to confirm.
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { sameName, type CustomerErasurePreview } from '../../../shared/privacy/api.ts';
import { useSession } from '../identity/session.tsx';
import { ErasureFlow } from '../privacy/ErasureFlow.tsx';
import { customersHref } from './paths.ts';

export default function CustomerErasurePage() {
  const { t } = useTranslation();
  const { session } = useSession();
  const { workspace = '', id: customerId = '' } = useParams();
  const company = session.workspace.name;
  return (
    <ErasureFlow<CustomerErasurePreview>
      subject={{
        path: `/privacy/customers/${encodeURIComponent(customerId)}`,
        exported: (language) => ({ scope: 'customer', customerId, language }),
        list: customersHref(workspace),
        typed: {
          type: 'text',
          maxLength: 100,
          expected: (preview) => preview.name,
          matches: (typed, preview) => sameName(typed, preview.name),
          body: (name) => ({ name }),
        },
        texts: {
          titleLoading: t('customers.erase.titleLoading'),
          back: t('customers.back'),
          intro: t('customers.erase.intro', { company }),
          forbiddenTitle: t('customers.erase.ownerOnlyTitle'),
          forbidden: t('customers.erase.ownerOnlyBody', { company }),
          gone: t('customers.erase.gone'),
          loadFailed: t('customers.erase.loadFailed'),
          confirmIntro: (name) => t('customers.erase.confirmIntro', { name }),
          typeLabel: t('customers.erase.typeLabel'),
          mismatch: t('customers.erase.mismatch'),
        },
      }}
    />
  );
}
