// Settings (SPEC-company §10), at /c/<workspace>/settings, for Owners: it leads to the pages the account
// menu also has, the company details, the members and the security log, each with what it's for.
import { Building2, ScrollText, Users } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import { companySettingsHref, membersHref, securityLogHref } from '../identity/paths.ts';
import { useSession } from '../identity/session.tsx';

const pages = [
  { of: 'company', icon: Building2, href: companySettingsHref, permission: 'company:manage' },
  { of: 'members', icon: Users, href: membersHref, permission: 'members:manage' },
  { of: 'securityLog', icon: ScrollText, href: securityLogHref, permission: 'security-log:read' },
] as const;

export default function SettingsPage() {
  const { t } = useTranslation();
  const { session } = useSession();

  const title = t('platform.modules.settings.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  return (
    <ul className="card settings-pages">
      {pages
        .filter(({ permission }) => can(session.role, permission))
        .map(({ of, icon: Icon, href }) => (
          <li key={of} className="settings-page">
            <Icon className="settings-icon" aria-hidden="true" />
            <div>
              <Link to={href(session.workspace.slug)} className="customers-link">
                {t(`identity.account.${of}`)}
              </Link>
              <p className="customers-sub">{t(`company.settings.${of}`)}</p>
            </div>
          </li>
        ))}
    </ul>
  );
}
