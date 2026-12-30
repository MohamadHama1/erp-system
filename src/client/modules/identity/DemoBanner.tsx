// The banner on every page of a demo company (SPEC-website §9.3): that it's all fictional, when it's
// deleted (by the visitor's own clock), and not to type real personal data. It's empty anywhere else.
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useDemo } from './session.tsx';

export function DemoBanner() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const demo = useDemo();
  const endsAt = demo?.endsAt;
  const recheck = demo?.recheck;

  // A page left open finds out at that moment, rather than at the next click.
  useEffect(() => {
    if (endsAt === undefined || recheck === undefined) return;
    const timer = setTimeout(recheck, new Date(endsAt).getTime() - Date.now() + 1000);
    return () => clearTimeout(timer);
  }, [endsAt, recheck]);

  if (endsAt === undefined) return null;
  // Kept on one line: "8:51" and "PM" belong together.
  const time = new Intl.DateTimeFormat(language, { timeStyle: 'short' })
    .format(new Date(endsAt))
    .replace(/\s/g, '\u00a0');
  return (
    <aside className="demo-banner" aria-label={t('identity.demo.banner.label')}>
      <strong>{t('identity.demo.banner.title')}</strong> {t('identity.demo.banner.text', { time })}
    </aside>
  );
}
