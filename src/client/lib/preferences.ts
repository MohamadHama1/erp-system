// Display preferences: design, theme and language (T10).
// Saved per browser in localStorage for now, and per user once `identity` exists.
// Stored values are untrusted (GEN-1): they're only used after matching an allowlist.
// public/theme-init.js applies the same rules before the first paint; tests/theme-init.test.ts
// checks that both agree.
import { defaultDesign, designs, type Design } from '../styles/designs.ts';

export const themes = ['light', 'dark', 'system'] as const;
export type Theme = (typeof themes)[number];
export const defaultTheme: Theme = 'system';

export const languages = ['en', 'sv', 'de', 'ar'] as const;
export type Language = (typeof languages)[number];
export const defaultLanguage: Language = 'en';

export type Mode = 'light' | 'dark';
export type Direction = 'ltr' | 'rtl';

export const storageKeys = {
  design: 'erp.design',
  theme: 'erp.theme',
  language: 'erp.language',
} as const;

export interface Preferences {
  design: Design;
  theme: Theme;
  language: Language;
}

type ReadableStorage = Pick<Storage, 'getItem'>;
type WritableStorage = Pick<Storage, 'setItem'>;

export function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/** Reads a stored value. Blocked or broken storage counts as nothing saved. */
export function readStored(storage: ReadableStorage | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Saves a value. Blocked storage (private mode, policies) just means it isn't remembered. */
export function writeStored(
  storage: WritableStorage | undefined,
  key: string,
  value: string,
): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // Nothing to do: the preference still applies for this visit.
  }
}

/** The saved language, else the first of the browser's languages we support, else English. */
export function detectLanguage(saved: unknown, browserLanguages: readonly string[]): Language {
  if (typeof saved === 'string' && (languages as readonly string[]).includes(saved)) {
    return saved as Language;
  }
  for (const tag of browserLanguages) {
    const primary = tag.toLowerCase().split('-')[0];
    const match = languages.find((language) => language === primary);
    if (match) return match;
  }
  return defaultLanguage;
}

export function resolveMode(theme: Theme, systemPrefersDark: boolean): Mode {
  if (theme === 'system') return systemPrefersDark ? 'dark' : 'light';
  return theme;
}

export function directionOf(language: Language): Direction {
  return language === 'ar' ? 'rtl' : 'ltr';
}

export function readPreferences(
  storage: ReadableStorage | undefined,
  browserLanguages: readonly string[],
): Preferences {
  return {
    design: pick(readStored(storage, storageKeys.design), designs, defaultDesign),
    theme: pick(readStored(storage, storageKeys.theme), themes, defaultTheme),
    language: detectLanguage(readStored(storage, storageKeys.language), browserLanguages),
  };
}

/** Puts the preferences on <html>: data-design, the dark class, lang and dir. */
export function applyToDocument(
  root: HTMLElement,
  preferences: Preferences,
  systemPrefersDark: boolean,
): void {
  root.dataset.design = preferences.design;
  root.classList.toggle('dark', resolveMode(preferences.theme, systemPrefersDark) === 'dark');
  root.lang = preferences.language;
  root.dir = directionOf(preferences.language);
}
