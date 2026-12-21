// The website's text (SPEC-website §10.1). English is written into the page itself; every language's
// messages are a separate chunk, and only the active one loads. Text always goes into the page as
// text, never as markup (INP-2).
import type { Language } from '../lib/preferences.ts';
import type en from './locales/en.json';

export type Messages = typeof en;

type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Every message's dotted key, such as `hero.title`. */
export type MessageKey = Leaves<Messages>;

export type Values = Readonly<Record<string, string | number>>;

/** Any page's messages: text, or groups of them. The legal pages bring their own (SPEC-privacy §8.1). */
export interface MessageTree {
  readonly [key: string]: string | MessageTree;
}
export type Translate = (key: MessageKey, values?: Values) => string;

const loaders: Record<Language, () => Promise<{ default: Messages }>> = {
  en: () => import('./locales/en.json'),
  sv: () => import('./locales/sv.json'),
  de: () => import('./locales/de.json'),
  ar: () => import('./locales/ar.json'),
};

export async function loadMessages(language: Language): Promise<Messages> {
  return (await loaders[language]()).default;
}

/** How numbers, money and dates are written in each language. Arabic keeps Latin digits. */
export const formatLocales: Record<Language, string> = {
  en: 'en-GB',
  sv: 'sv-SE',
  de: 'de-DE',
  ar: 'ar-u-nu-latn',
};

/** The message at a dotted key, or undefined. Keys come from the page, so only own keys count. */
export function lookup(messages: MessageTree, key: string): string | undefined {
  let node: unknown = messages;
  for (const part of key.split('.')) {
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, part)) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/** A message with its {{placeholders}} filled. A missing key comes back as the key. */
export function translate(messages: MessageTree, key: string, values: Values = {}): string {
  const text = lookup(messages, key) ?? key;
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : whole,
  );
}

export function translator(messages: Messages): Translate {
  return (key, values) => translate(messages, key, values);
}

interface Translatable {
  readonly dataset: DOMStringMap;
  textContent: string | null;
  setAttribute(name: string, value: string): void;
}

interface Root {
  querySelectorAll(selector: string): Iterable<Translatable>;
}

/**
 * Fills the page's text: `data-i18n` sets an element's text, `data-i18n-label` its aria-label, and
 * `data-i18n-content` a meta tag's content. Values fill the placeholders, such as the rule count.
 */
export function applyText(root: Root, messages: MessageTree, values: Values = {}): void {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.textContent = translate(messages, el.dataset.i18n ?? '', values);
  }
  for (const el of root.querySelectorAll('[data-i18n-label]')) {
    el.setAttribute('aria-label', translate(messages, el.dataset.i18nLabel ?? '', values));
  }
  for (const el of root.querySelectorAll('[data-i18n-content]')) {
    el.setAttribute('content', translate(messages, el.dataset.i18nContent ?? '', values));
  }
}
