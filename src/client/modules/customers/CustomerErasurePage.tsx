// Deleting a customer permanently (SPEC-customers §7, T32), at
// /c/<workspace>/customers/<id>/delete, opened from the customer's page. The Owner types the
// customer's name to confirm. Their projects stay, so the page lists them first: what the company
// wrote in them can still be about the customer (SPEC-tasks §9, T38).
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { sameName, type CustomerErasurePreview } from '../../../shared/privacy/api.ts';
import { useSession } from '../identity/session.tsx';
import { ErasureFlow } from '../privacy/ErasureFlow.tsx';
import { projectHref } from '../tasks/paths.ts';
import { customersHref } from './paths.ts';

function LinkedProjects({ preview: { name, projects } }: { preview: CustomerErasurePreview }) {
  const { t } = useTranslation();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const id = useId();
  if (projects.total === 0) return null;
  return (
    <section className="card members-card" aria-labelledby={id}>
      <h3 id={id} className="members-card-title">
        {t('customers.erase.projectsTitle')}
      </h3>
      <p className="members-card-intro">
        {t('customers.erase.projectsIntro', { company: session.workspace.name, name })}
      </p>
      <ul className="privacy-linked">
        {projects.items.map((project) => (
          <li key={project.id}>
            <Link className="text-link" to={projectHref(workspace, project.id)}>
              <bdi>{project.name}</bdi>
            </Link>
          </li>
        ))}
      </ul>
      {projects.items.length < projects.total && (
        <p className="field-hint">
          {t('customers.erase.projectsMore', {
            shown: projects.items.length,
            total: projects.total,
          })}
        </p>
      )}
    </section>
  );
}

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
        extra: (preview) => <LinkedProjects preview={preview} />,
        texts: {
          titleLoading: t('customers.erase.titleLoading'),
          back: t('customers.back'),
          intro: t('customers.erase.intro', { company }),
          forbiddenTitle: t('customers.erase.ownerOnlyTitle'),
          forbidden: t('customers.erase.ownerOnlyBody', { company }),
          gone: t('customers.erase.gone'),
          loadFailed: t('customers.erase.loadFailed'),
          staying: {
            title: t('customers.erase.stayingTitle'),
            hint: t('customers.erase.stayingHint'),
          },
          confirmIntro: (name) => t('customers.erase.confirmIntro', { name }),
          typeLabel: t('customers.erase.typeLabel'),
          mismatch: t('customers.erase.mismatch'),
        },
      }}
    />
  );
}
