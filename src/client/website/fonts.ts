// The website's fonts, shared with the legal pages (SPEC-privacy §8.1).
import type { Language } from '../lib/preferences.ts';

/**
 * Loads the fonts the text is set in, and in Arabic Readex Pro's Arabic letters too, so the text
 * shows once, already in them (SPEC-website §7). If they fail, it shows in the fallback fonts.
 */
export async function loadFonts(language: Language): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load('700 1em "Manrope Variable"'),
      document.fonts.load('400 1em "Readex Pro Variable"'),
      ...(language === 'ar' ? [document.fonts.load('400 1em "Readex Pro Variable"', 'ع')] : []),
    ]);
  } catch {
    // The fallback fonts have matching metrics.
  }
}
