// What the Appearance menu holds: the design and the theme. Loaded after the page (lazy-menu.tsx).
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { pick, themes } from '../../lib/preferences.ts';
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
import type { LazyMenuProps } from '../ui/lazy-menu.tsx';

export default function AppearanceChoices({ trigger, defaultOpen }: LazyMenuProps) {
  const { t } = useTranslation();
  const { design, theme, setDesign, setTheme } = usePreferences();

  return (
    <DropdownMenu defaultOpen={defaultOpen}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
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
