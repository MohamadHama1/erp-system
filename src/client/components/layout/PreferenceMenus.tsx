// The top bar's Appearance menu (design and theme) and Language menu. What they hold is loaded after
// the page (lazy-menu.tsx).
import { Languages, Palette } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { LazyMenu } from '../ui/lazy-menu.tsx';

const appearance = () => import('./AppearanceChoices.tsx');
const languages = () => import('./LanguageChoices.tsx');

export function AppearanceMenu() {
  const { t } = useTranslation();
  return (
    <LazyMenu load={appearance} menu={{}} label={t('platform.header.appearance')}>
      <Palette className="size-5" aria-hidden="true" />
    </LazyMenu>
  );
}

export function LanguageMenu() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  return (
    // The name holds the code the button shows, as WCAG 2.5.3 asks: "Language: EN".
    <LazyMenu
      load={languages}
      menu={{}}
      label={`${t('platform.header.language')}: ${language.toUpperCase()}`}
      className="language-button"
    >
      <Languages className="size-5" aria-hidden="true" />
      <span className="language-code" aria-hidden="true">
        {language.toUpperCase()}
      </span>
    </LazyMenu>
  );
}
