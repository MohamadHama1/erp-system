// Navigation for the desktop sidebar (or Workspace's icon rail) and the phone drawer. It lists only
// the pages the signed-in role may open (the permission matrix), and leaves out a group with none.
import { useTranslation } from 'react-i18next';
import { NavLink, useParams } from 'react-router';
import { workspaceHref } from '../../modules/identity/paths.ts';
import { useSession } from '../../modules/identity/session.tsx';
import { BrandMark } from './BrandMark.tsx';
import { canOpen, navItems } from './nav.ts';

const groups = ['main', 'other'] as const;

export function Sidebar({
  variant,
  onNavigate,
}: {
  variant: 'desktop' | 'drawer';
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  const { session } = useSession();
  const shown = groups
    .map((group) => ({
      group,
      items: navItems.filter((item) => item.group === group && canOpen(session.role, item)),
    }))
    .filter(({ items }) => items.length > 0);

  return (
    <div className="sidebar" data-variant={variant}>
      <div className="sidebar-brand">
        <BrandMark />
        <span className="sidebar-brand-name">{t('platform.app.name')}</span>
      </div>
      <nav aria-label={t('platform.nav.label')} className="sidebar-nav">
        {shown.map(({ group, items }) => (
          <div key={group} className="nav-group">
            <h2 id={`nav-${variant}-${group}`} className="nav-group-label">
              {t(`platform.nav.${group}`)}
            </h2>
            <ul aria-labelledby={`nav-${variant}-${group}`}>
              {items.map((item) => {
                const label = t(`platform.modules.${item.key}.title`);
                return (
                  <li key={item.key}>
                    <NavLink
                      to={workspaceHref(workspace, item.path)}
                      end={item.path === '/'}
                      className="nav-link"
                      data-label={label}
                      onClick={onNavigate}
                    >
                      <item.icon className="nav-icon" aria-hidden="true" />
                      <span className="nav-label">{label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}
