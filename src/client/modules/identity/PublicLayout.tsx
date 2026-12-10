// The frame for pages outside the app: the brand, appearance and language, and the page. Sign-up
// and sign-in use it; the website (T24a) joins it later.
import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet } from 'react-router';
import { BrandMark } from '../../components/layout/BrandMark.tsx';
import { AppearanceMenu, LanguageMenu } from '../../components/layout/PreferenceMenus.tsx';

export function PublicLayout() {
  const { t } = useTranslation();

  return (
    <div className="public-page">
      <a href="#main" className="skip-link">
        {t('platform.app.skipToContent')}
      </a>
      <header className="public-header">
        <Link to="/" className="public-brand">
          <BrandMark />
          <span>{t('platform.app.name')}</span>
        </Link>
        <div className="public-tools">
          <AppearanceMenu />
          <LanguageMenu />
        </div>
      </header>
      <main id="main" tabIndex={-1} className="public-main">
        <Suspense fallback={<p className="page-loading">{t('platform.app.loading')}</p>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
