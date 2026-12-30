// The pages of a module that isn't for every role (the permission matrix), such as the quotes (T42):
// whoever may not open them is told so, on any of its addresses. The server refuses that module's
// requests on its own (ADM-1); this only saves a confusing page with nothing on it.
import { Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { canOpen, navItems, type PageKey } from '../components/layout/nav.ts';
import { useSession } from '../modules/identity/session.tsx';

export default function ModuleGate({ page }: { page: PageKey }) {
  const { t } = useTranslation();
  const { session } = useSession();
  const item = navItems.find((candidate) => candidate.key === page);
  if (item !== undefined && canOpen(session.role, item)) return <Outlet />;

  return (
    <section className="card placeholder" aria-labelledby="no-access-title">
      <span className="placeholder-chip" aria-hidden="true">
        <Lock className="size-6" />
      </span>
      <div>
        <h2 id="no-access-title" className="placeholder-title">
          {t('platform.noAccess.title')}
        </h2>
        <p className="placeholder-body">
          {t('platform.noAccess.body', {
            page: t(`platform.modules.${page}.title`),
            role: t(`identity.account.roles.${session.role}`),
            company: session.workspace.name,
          })}
        </p>
      </div>
    </section>
  );
}
