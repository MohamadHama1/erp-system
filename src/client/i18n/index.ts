// Translations (SPEC-platform §8.3). English is bundled as the fallback; the other languages are
// separate chunks, loaded only when chosen. Keys are namespaced by module: `platform.nav.label`.
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Language } from '../lib/preferences.ts';
import en from './en.json';

type Messages = typeof en;

const loaders: Record<Exclude<Language, 'en'>, () => Promise<{ default: Messages }>> = {
  sv: () => import('./sv.json'),
  de: () => import('./de.json'),
  ar: () => import('./ar.json'),
};

/** Makes sure a language's messages are loaded, then switches to it. */
export async function switchLanguage(language: Language): Promise<void> {
  if (language !== 'en' && !i18n.hasResourceBundle(language, 'translation')) {
    const messages = await loaders[language]();
    i18n.addResourceBundle(language, 'translation', messages.default);
  }
  await i18n.changeLanguage(language);
}

export async function initI18n(language: Language): Promise<void> {
  await i18n.use(initReactI18next).init({
    resources: { en: { translation: en } },
    lng: 'en',
    fallbackLng: 'en',
    // React escapes everything it renders, so i18next mustn't escape a second time (INP-2).
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  await switchLanguage(language);
}

export { i18n };
