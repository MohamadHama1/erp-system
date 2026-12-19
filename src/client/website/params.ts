// The values the website takes from outside (SPEC-website §3.4, §8.3): the address and the saved
// language. All of them are untrusted, so only allowlisted values are ever used (GEN-1, INP-2).
// public/website-init.js applies the same language rule before the first paint;
// tests/website-init.test.ts checks that the two agree.
import type { CountryCode } from '../../shared/jurisdiction/types.ts';
import { detectLanguage, languages, type Language } from '../lib/preferences.ts';
import { stopIds, type StopId } from './timeline.ts';

export const countries = ['SE', 'DE'] as const satisfies readonly CountryCode[];

export interface Address {
  /** `?lang=en|sv|de|ar` */
  readonly language?: Language;
  /** `?country=SE|DE` */
  readonly country?: CountryCode;
  /** `?calm`: the calm version, whatever the browser can do. */
  readonly calm: boolean;
  /** `#invoices` and the like: the stop to open at. */
  readonly stop?: StopId;
}

function allowed<T extends string>(value: string | null, list: readonly T[]): T | undefined {
  return value !== null && (list as readonly string[]).includes(value) ? (value as T) : undefined;
}

/** Reads the address. Anything that isn't an allowed value is ignored. */
export function readAddress(search: string, hash: string): Address {
  const params = new URLSearchParams(search);
  const language = allowed(params.get('lang'), languages);
  const country = allowed(params.get('country'), countries);
  const stop = allowed(hash.startsWith('#') ? hash.slice(1) : null, stopIds);
  return {
    calm: params.has('calm'),
    ...(language ? { language } : {}),
    ...(country ? { country } : {}),
    ...(stop ? { stop } : {}),
  };
}

/** `?lang=` first, then the language saved by the app or the website, then the browser's, then English. */
export function chooseLanguage(
  address: Address,
  saved: unknown,
  browserLanguages: readonly string[],
): Language {
  return address.language ?? detectLanguage(saved, browserLanguages);
}

/** `?country=` first; otherwise Germany for a German reader, and Sweden for everyone else. */
export function chooseCountry(address: Address, language: Language): CountryCode {
  return address.country ?? (language === 'de' ? 'DE' : 'SE');
}

/** A stop id from a link or a heading, if it is one. */
export function asStop(value: string | undefined): StopId | undefined {
  return allowed(value ?? null, stopIds);
}
