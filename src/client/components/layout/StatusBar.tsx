// The status bar along the bottom (shown by the Classic design). The company and its country
// rules join it once the `company` module exists.
import { useTranslation } from 'react-i18next';

export function StatusBar() {
  const { t } = useTranslation();

  return (
    <footer className="statusbar">
      <div>
        <span>{t('platform.status.data')}</span>
        <strong>{t('platform.status.demoData')}</strong>
      </div>
      <div>
        <span>{t('platform.status.version')}</span>
        <strong>{__APP_VERSION__}</strong>
      </div>
    </footer>
  );
}
