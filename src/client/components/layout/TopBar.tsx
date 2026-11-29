// The top bar: the page title, and the tools (appearance, language, and placeholders for the
// notification bell and the account menu, which `notifications` and `identity` fill in).
import { Bell, ChevronRight, CircleUser, Menu } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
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
          <Link to="/">{t('platform.nav.home')}</Link>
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
        <IconButton label={`${t('platform.header.account')}: ${later}`} disabled>
          <CircleUser className="size-5" aria-hidden="true" />
        </IconButton>
      </div>
    </header>
  );
}
