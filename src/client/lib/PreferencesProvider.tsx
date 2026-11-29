// React side of the display preferences (T10). public/theme-init.js has already applied the saved
// values before the first paint; this keeps <html> in step with later changes and saves them.
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { switchLanguage } from '../i18n/index.ts';
import type { Design } from '../styles/designs.ts';
import {
  applyToDocument,
  directionOf,
  storageKeys,
  writeStored,
  type Direction,
  type Language,
  type Preferences,
  type Theme,
} from './preferences.ts';

interface PreferencesValue extends Preferences {
  direction: Direction;
  setDesign: (design: Design) => void;
  setTheme: (theme: Theme) => void;
  setLanguage: (language: Language) => void;
}

const PreferencesContext = createContext<PreferencesValue | null>(null);
const darkQuery = '(prefers-color-scheme: dark)';

/** localStorage, or nothing when the browser blocks it. */
export function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** A short colour cross-fade while the look changes. app.css drops it under reduced motion. */
function crossFade(): void {
  const root = document.documentElement;
  root.classList.add('look-changing');
  window.setTimeout(() => root.classList.remove('look-changing'), 250);
}

export function PreferencesProvider({
  initial,
  children,
}: {
  initial: Preferences;
  children: ReactNode;
}) {
  const [preferences, setPreferences] = useState(initial);

  useEffect(() => {
    const query = window.matchMedia(darkQuery);
    const apply = () => applyToDocument(document.documentElement, preferences, query.matches);
    apply();
    // "System" follows the operating system live (SPEC-platform §8.4).
    if (preferences.theme !== 'system') return;
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, [preferences]);

  const setDesign = useCallback((design: Design) => {
    crossFade();
    writeStored(browserStorage(), storageKeys.design, design);
    setPreferences((current) => ({ ...current, design }));
  }, []);

  const setTheme = useCallback((theme: Theme) => {
    crossFade();
    writeStored(browserStorage(), storageKeys.theme, theme);
    setPreferences((current) => ({ ...current, theme }));
  }, []);

  const setLanguage = useCallback((language: Language) => {
    writeStored(browserStorage(), storageKeys.language, language);
    // The messages load first, so the page never shows a half-translated state.
    switchLanguage(language).then(
      () => setPreferences((current) => ({ ...current, language })),
      () => undefined, // Offline or a failed chunk: stay in the current language.
    );
  }, []);

  const value = useMemo(
    () => ({
      ...preferences,
      direction: directionOf(preferences.language),
      setDesign,
      setTheme,
      setLanguage,
    }),
    [preferences, setDesign, setTheme, setLanguage],
  );

  return <PreferencesContext value={value}>{children}</PreferencesContext>;
}

export function usePreferences(): PreferencesValue {
  const value = use(PreferencesContext);
  if (!value) throw new Error('usePreferences() needs a <PreferencesProvider> above it.');
  return value;
}
