// Translations (SPEC-platform §8.3). Each language is a file of its own, and only the chosen one is
// loaded; public/early.js starts that at once (§8.7). Every language has every key (locales.test.ts),
// so none needs another as a fallback. Keys are namespaced by module: `platform.nav.label`.
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Language } from '../lib/preferences.ts';
import type en from './en.json';

type Messages = typeof en;

const loaders: Record<Language, () => Promise<{ default: Messages }>> = {
  en: () => import('./en.json'),
  sv: () => import('./sv.json'),
  de: () => import('./de.json'),
  ar: () => import('./ar.json'),
};

/** Makes sure a language's messages are loaded, then switches to it. */
export async function switchLanguage(language: Language): Promise<void> {
  if (!i18n.hasResourceBundle(language, 'translation')) {
    const messages = await loaders[language]();
    i18n.addResourceBundle(language, 'translation', messages.default);
  }
  await i18n.changeLanguage(language);
}

export async function initI18n(language: Language): Promise<void> {
  await i18n.use(initReactI18next).init({
    resources: {},
    fallbackLng: false,
    // React escapes everything it renders, so i18next mustn't escape a second time (INP-2).
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  await switchLanguage(language);
}
