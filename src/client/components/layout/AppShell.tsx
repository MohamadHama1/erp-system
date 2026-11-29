// The frame every module plugs into (T10): skip link, sidebar or rail on desktop, drawer on phones,
// top bar, the page, and the status bar.
import { Suspense, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation } from 'react-router';
import { MobileNav } from './MobileNav.tsx';
import { navItemFor } from './nav.ts';
import { Sidebar } from './Sidebar.tsx';
import { StatusBar } from './StatusBar.tsx';
import { TopBar } from './TopBar.tsx';

const desktop = '(min-width: 1024px)';

export function AppShell() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const page = navItemFor(pathname);
  const drawer = useRef<HTMLDialogElement>(null);
  const closeDrawer = useCallback(() => drawer.current?.close(), []);

  // Close the drawer after navigating, and when the screen grows into the desktop layout.
  useEffect(closeDrawer, [pathname, closeDrawer]);
  useEffect(() => {
    const query = window.matchMedia(desktop);
    query.addEventListener('change', closeDrawer);
    return () => query.removeEventListener('change', closeDrawer);
  }, [closeDrawer]);

  const title = page ? t(`platform.modules.${page.key}.title`) : t('platform.notFound.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  return (
    <>
      <a href="#main" className="skip-link">
        {t('platform.app.skipToContent')}
      </a>
      <div className="shell">
        <div className="shell-side">
          <Sidebar variant="desktop" />
        </div>
        <div className="shell-body">
          <TopBar page={page} onOpenMenu={() => drawer.current?.showModal()} />
          <main id="main" tabIndex={-1} className="shell-main">
            <Suspense fallback={<p className="page-loading">{t('platform.app.loading')}</p>}>
              <Outlet />
            </Suspense>
          </main>
          <StatusBar />
        </div>
      </div>
      <MobileNav ref={drawer} onClose={closeDrawer} />
    </>
  );
}
