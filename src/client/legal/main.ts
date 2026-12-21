// The legal pages' script (SPEC-privacy §8.1): the language, chosen as the website chooses it, and
// the language menu. The English text is in each page; another language's text loads as its own
// chunk and goes into the page as text, never as markup (INP-2).
import './legal.css';
import {
  directionOf,
  languages,
  readStored,
  storageKeys,
  writeStored,
  type Language,
} from '../lib/preferences.ts';
import { formatDay } from '../lib/dates.ts';
import { loadFonts } from '../website/fonts.ts';
import { applyText, formatLocales, type MessageTree } from '../website/i18n.ts';
import { chooseLanguage, readAddress } from '../website/params.ts';

const loaders: Record<Language, () => Promise<{ default: MessageTree }>> = {
  en: () => import('./locales/en.json'),
  sv: () => import('./locales/sv.json'),
  de: () => import('./locales/de.json'),
  ar: () => import('./locales/ar.json'),
};

const root = document.documentElement;
const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
})();
const select = document.querySelector<HTMLSelectElement>('[data-lang]');

function show(language: Language, messages: MessageTree): void {
  applyText(
    { querySelectorAll: (selector) => document.querySelectorAll<HTMLElement>(selector) },
    messages,
  );
  for (const time of document.querySelectorAll<HTMLTimeElement>('time[data-date]')) {
    time.textContent = formatDay(time.dateTime, formatLocales[language]);
  }
  root.lang = language;
  root.dir = directionOf(language);
  if (select) select.value = language;
}

async function setLanguage(next: Language): Promise<void> {
  writeStored(storage, storageKeys.language, next); // the website and sign-in follow it
  const [messages] = await Promise.all([loaders[next](), loadFonts(next)]);
  show(next, messages.default);
  const url = new URL(window.location.href);
  if (url.searchParams.has('lang')) {
    url.searchParams.set('lang', next);
    window.history.replaceState(null, '', url);
  }
}

async function start(): Promise<void> {
  const language = chooseLanguage(
    readAddress(window.location.search, window.location.hash),
    readStored(storage, storageKeys.language),
    navigator.languages,
  );
  select?.addEventListener('change', () => {
    const next = languages.find((value) => value === select.value);
    if (next) void setLanguage(next);
  });
  void loadFonts(language).finally(() => root.classList.remove('is-loading-fonts'));
  try {
    // English is in the page already; another language replaces it before it's shown.
    if (language !== 'en') show(language, (await loaders[language]()).default);
  } finally {
    root.classList.remove('is-translating');
  }
}

void start();
