// What a page shows until its module is built: what it will hold, and that it's on the plan. A
// page the signed-in role may not open (the permission matrix) says so instead. The server refuses
// that module's requests on its own (ADM-1); this only saves a confusing empty page.
import { Construction, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { canOpen, navItems, type PageKey } from '../components/layout/nav.ts';
import { useSession } from '../modules/identity/session.tsx';

export default function ModulePage({ page }: { page: PageKey }) {
  const { t } = useTranslation();
  const { session } = useSession();
  const name = t(`platform.modules.${page}.title`);
  const item = navItems.find((candidate) => candidate.key === page);
  const allowed = item === undefined || canOpen(session.role, item);
  const Icon = allowed ? Construction : Lock;

  return (
    <section className="card placeholder" aria-labelledby="placeholder-title">
      <span className="placeholder-chip" aria-hidden="true">
        <Icon className="size-6" />
      </span>
      <div>
        <h2 id="placeholder-title" className="placeholder-title">
          {allowed ? t('platform.placeholder.title') : t('platform.noAccess.title')}
        </h2>
        <p className="placeholder-body">
          {allowed
            ? t('platform.placeholder.body', { module: name })
            : t('platform.noAccess.body', {
                page: name,
                role: t(`identity.account.roles.${session.role}`),
                company: session.workspace.name,
              })}
        </p>
      </div>
    </section>
  );
}
