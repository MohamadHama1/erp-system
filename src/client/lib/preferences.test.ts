import { describe, expect, it } from 'vitest';
import {
  detectLanguage,
  directionOf,
  pick,
  readPreferences,
  readStored,
  resolveMode,
  storageKeys,
  themes,
  writeStored,
} from './preferences.ts';

function storageWith(values: Record<string, string>) {
  return { getItem: (key: string) => values[key] ?? null };
}

const blockedStorage = {
  getItem: () => {
    throw new Error('SecurityError: storage is blocked');
  },
  setItem: () => {
    throw new Error('SecurityError: storage is blocked');
  },
};

describe('pick', () => {
  it('keeps an allowed value and replaces anything else with the fallback', () => {
    expect(pick('dark', themes, 'system')).toBe('dark');
    expect(pick('neon', themes, 'system')).toBe('system');
    expect(pick('<img src=x onerror=alert(1)>', themes, 'system')).toBe('system');
    expect(pick(null, themes, 'system')).toBe('system');
    expect(pick(42, themes, 'system')).toBe('system');
  });
});

describe('detectLanguage', () => {
  it('prefers a valid saved language', () => {
    expect(detectLanguage('sv', ['de-DE'])).toBe('sv');
  });

  it('falls back to the first supported browser language, by its primary subtag', () => {
    expect(detectLanguage(null, ['fr-FR', 'de-AT', 'sv'])).toBe('de');
    expect(detectLanguage('xx', ['AR-eg'])).toBe('ar');
  });

  it('falls back to English when nothing matches', () => {
    expect(detectLanguage(null, ['fr', 'es-ES'])).toBe('en');
    expect(detectLanguage(undefined, [])).toBe('en');
  });
});

describe('resolveMode and directionOf', () => {
  it('follows the system only when the theme is system', () => {
    expect(resolveMode('system', true)).toBe('dark');
    expect(resolveMode('system', false)).toBe('light');
    expect(resolveMode('light', true)).toBe('light');
    expect(resolveMode('dark', false)).toBe('dark');
  });

  it('makes Arabic right-to-left and the rest left-to-right', () => {
    expect(directionOf('ar')).toBe('rtl');
    expect(directionOf('en')).toBe('ltr');
    expect(directionOf('sv')).toBe('ltr');
    expect(directionOf('de')).toBe('ltr');
  });
});

describe('readPreferences', () => {
  it('reads valid saved values', () => {
    const storage = storageWith({
      [storageKeys.design]: 'workspace',
      [storageKeys.theme]: 'dark',
      [storageKeys.language]: 'ar',
    });
    expect(readPreferences(storage, ['en'])).toEqual({
      design: 'workspace',
      theme: 'dark',
      language: 'ar',
    });
  });

  it('ignores tampered values and uses the defaults', () => {
    const storage = storageWith({
      [storageKeys.design]: 'soft" onclick="x',
      [storageKeys.theme]: 'midnight',
      [storageKeys.language]: 'klingon',
    });
    expect(readPreferences(storage, ['sv-SE'])).toEqual({
      design: 'soft',
      theme: 'system',
      language: 'sv',
    });
  });

  it('works when storage is missing or blocked', () => {
    expect(readPreferences(undefined, [])).toEqual({
      design: 'soft',
      theme: 'system',
      language: 'en',
    });
    expect(readStored(blockedStorage, storageKeys.design)).toBeNull();
    expect(() => writeStored(blockedStorage, storageKeys.design, 'sky')).not.toThrow();
  });
});
