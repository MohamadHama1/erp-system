// The frame for pages outside the app: the brand, appearance and language, and the page. Sign-up,
// sign-in and the 2FA pages use it; the website (T24a) joins it later.
import { Suspense, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { BrandMark } from '../../components/layout/BrandMark.tsx';
import { AppearanceMenu, LanguageMenu } from '../../components/layout/PreferenceMenus.tsx';
import { DemoBanner } from './DemoBanner.tsx';

/** The page comes from the route, or, for the 2FA pages behind the session gate, as children. */
export function PublicLayout({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();

  return (
    <div className="public-page">
      <a href="#main" className="skip-link">
        {t('platform.app.skipToContent')}
      </a>
      <header className="public-header">
        {/* The website is a page of its own, so this loads it in full (SPEC-website §10.1). */}
        <a href="/" className="public-brand">
          <BrandMark />
          <span>{t('platform.app.name')}</span>
        </a>
        <div className="public-tools">
          <AppearanceMenu />
          <LanguageMenu />
        </div>
      </header>
      <DemoBanner />
      <main id="main" tabIndex={-1} className="public-main">
        <Suspense fallback={<p className="page-loading">{t('platform.app.loading')}</p>}>
          {children ?? <Outlet />}
        </Suspense>
      </main>
    </div>
  );
}
