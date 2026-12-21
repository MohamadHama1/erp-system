// The top bar's Appearance menu (design and theme) and Language menu.
import { Languages, Palette } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { languages, pick, themes } from '../../lib/preferences.ts';
import { designs } from '../../styles/designs.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.tsx';
import { IconButton } from '../ui/icon-button.tsx';

export function AppearanceMenu() {
  const { t } = useTranslation();
  const { design, theme, setDesign, setTheme } = usePreferences();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label={t('platform.header.appearance')}>
          <Palette className="size-5" aria-hidden="true" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>{t('platform.header.design')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={design}
          onValueChange={(value) => setDesign(pick(value, designs, design))}
        >
          {designs.map((option) => (
            <DropdownMenuRadioItem key={option} value={option}>
              {t(`platform.designs.${option}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('platform.header.theme')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(value) => setTheme(pick(value, themes, theme))}
        >
          {themes.map((option) => (
            <DropdownMenuRadioItem key={option} value={option}>
              {t(`platform.themes.${option}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function LanguageMenu() {
  const { t } = useTranslation();
  const { language, setLanguage } = usePreferences();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* The name holds the code the button shows, as WCAG 2.5.3 asks: "Language: EN". */}
        <IconButton
          label={`${t('platform.header.language')}: ${language.toUpperCase()}`}
          className="language-button"
        >
          <Languages className="size-5" aria-hidden="true" />
          <span className="language-code" aria-hidden="true">
            {language.toUpperCase()}
          </span>
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>{t('platform.header.language')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={language}
          onValueChange={(value) => setLanguage(pick(value, languages, language))}
        >
          {languages.map((option) => (
            <DropdownMenuRadioItem key={option} value={option} lang={option}>
              {t(`platform.languages.${option}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
