// The top bar: the page title, and the tools (appearance, language, a placeholder for the
// notification bell, which `notifications` fills in, and the account menu).
import { Bell, ChevronRight, Menu } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { AccountMenu } from '../../modules/identity/AccountMenu.tsx';
import { workspaceHome } from '../../modules/identity/paths.ts';
import { IconButton } from '../ui/icon-button.tsx';
import type { NavItem } from './nav.ts';
import { AppearanceMenu, LanguageMenu } from './PreferenceMenus.tsx';

export function TopBar({
  page,
  onOpenMenu,
}: {
  page: NavItem | undefined;
  onOpenMenu: () => void;
}) {
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  const title = page ? t(`platform.modules.${page.key}.title`) : t('platform.notFound.title');
  const description = page
    ? t(`platform.modules.${page.key}.description`)
    : t('platform.notFound.body');
  const later = t('platform.header.comingLater');

  return (
    <header className="topbar">
      <IconButton label={t('platform.nav.openMenu')} className="topbar-menu" onClick={onOpenMenu}>
        <Menu className="size-5" aria-hidden="true" />
      </IconButton>
      <div className="topbar-title">
        <h1 className="page-title">{title}</h1>
        <p className="page-description">{description}</p>
        <nav className="breadcrumb" aria-label={t('platform.nav.breadcrumb')}>
          <Link to={workspaceHome(workspace)}>{t('platform.nav.home')}</Link>
          <ChevronRight className="breadcrumb-chevron" aria-hidden="true" />
          <span aria-current="page">{title}</span>
        </nav>
      </div>
      <div className="topbar-tools">
        <AppearanceMenu />
        <LanguageMenu />
        <IconButton label={`${t('platform.header.notifications')}: ${later}`} disabled>
          <Bell className="size-5" aria-hidden="true" />
        </IconButton>
        <AccountMenu />
      </div>
    </header>
  );
}
