// The website's entry (SPEC-website §3, §10): the language, the country, the calm version, the
// scroll driver, the lift panel and the phone menu. The text is in the page itself; the facts and
// screens load right after the first paint, and the 3D world after them.
import './styles.css';
import type { CountryCode } from '../../shared/jurisdiction/types.ts';
import {
  directionOf,
  languages,
  readStored,
  storageKeys,
  writeStored,
  type Language,
} from '../lib/preferences.ts';
import { h } from './dom.ts';
import { applyText, formatLocales, loadMessages, translator, type Messages } from './i18n.ts';
import { asStop, chooseCountry, chooseLanguage, countries, readAddress } from './params.ts';
import {
  arrivalOf,
  copyState,
  currentStop,
  ranges,
  stopAtLine,
  totalLength,
  type Range,
  type StopId,
} from './timeline.ts';
import type { ScreenContext } from './content.ts';
import type { Side, Sides, World } from './world/index.ts';

type Content = typeof import('./content.ts');

const root = document.documentElement;
const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
})();
const address = readAddress(window.location.search, window.location.hash);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const saveData = Boolean(
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData,
);

function canUseWebGL2(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext(); // a test only: give the GPU it back
    return gl !== null;
  } catch {
    return false;
  }
}

// /website-init.js chose the world before the first paint, from what the browser says it has.
// Whether WebGL2 really works is checked just after that paint (start), because making a WebGL
// context holds the page up for a moment.
let worldMode = root.classList.contains('world');

/**
 * Loads the fonts the text is set in, and in Arabic Readex Pro's Arabic letters too, so the text
 * shows once, already in them (SPEC-website §7). If they fail, it shows in the fallback fonts.
 */
async function loadFonts(language: Language): Promise<void> {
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

const state: { language: Language; country: CountryCode; messages?: Messages } = {
  language: chooseLanguage(address, readStored(storage, storageKeys.language), navigator.languages),
  country: 'SE',
};
state.country = chooseCountry(address, state.language);

const list = ranges();
const byId = new Map<StopId, Range>(list.map((range) => [range.id, range]));

function required<T extends Element>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`The page has no ${selector}`);
  return el;
}

const isSide = (value: string | undefined): value is Side =>
  value === 'lead' || value === 'trail' || value === 'centre';

const blocks = [...document.querySelectorAll<HTMLElement>('[data-stop]')].flatMap((el) => {
  const id = asStop(el.dataset.stop);
  const range = id && byId.get(id);
  return range ? [{ el, range, side: isSide(el.dataset.side) ? el.dataset.side : 'lead' }] : [];
});
const sides: Sides = Object.fromEntries(blocks.map(({ range, side }) => [range.id, side]));
const floorLinks = [...document.querySelectorAll<HTMLAnchorElement>('.lift [data-stop-link]')];
const floorNumber = required<HTMLElement>('[data-floor-number]');
const factsList = required<HTMLElement>('[data-facts]');
const minimum = required<HTMLElement>('[data-minimum]');
const languageSelect = required<HTMLSelectElement>('[data-lang]');
const menuButton = required<HTMLButtonElement>('[data-menu]');
const tools = required<HTMLElement>('[data-tools]');
const spacer = required<HTMLElement>('[data-spacer]');
const calmBoxes = [...document.querySelectorAll<HTMLElement>('[data-screen]')];

let content: Content | undefined;
let world: World | undefined;

// ---------- Text, facts and screens ----------
function screenContext(messages: Messages): ScreenContext {
  return {
    country: state.country,
    language: state.language,
    t: translator(messages),
    locale: formatLocales[state.language],
    today: new Date(),
  };
}

function applyLanguage(messages: Messages): void {
  applyText(
    { querySelectorAll: (selector) => document.querySelectorAll<HTMLElement>(selector) },
    messages,
    { n: __WEBSITE_RULE_COUNT__ },
  );
  root.lang = state.language;
  root.dir = directionOf(state.language);
  languageSelect.value = state.language;
}

function renderFacts(changed: boolean): void {
  if (!content || !state.messages) return;
  const ctx = screenContext(state.messages);
  const rows = content.countryFacts(state.country, ctx.t, ctx.locale, ctx.today);
  factsList.replaceChildren(
    ...rows.flatMap(({ label, value }) => [
      h('dt', {}, label),
      h('dd', { className: changed && !reducedMotion ? 'is-changing' : undefined }, value),
    ]),
  );
  minimum.textContent = content.minimumLine(state.country, ctx.t);
}

/** Scales a calm screen's fixed-size content to the width of its box. */
function fitCalm(box: HTMLElement): void {
  const inner = box.firstElementChild;
  if (!(inner instanceof HTMLElement) || inner.offsetWidth === 0) return;
  box.style.setProperty('--s', String(box.clientWidth / inner.offsetWidth));
  box.style.aspectRatio = `${inner.offsetWidth} / ${inner.offsetHeight}`;
}

const calmObserver = new ResizeObserver((entries) => {
  for (const entry of entries) {
    if (entry.target instanceof HTMLElement) fitCalm(entry.target);
  }
});

function renderCalmScreens(): void {
  if (worldMode || !content || !state.messages) return;
  const ctx = screenContext(state.messages);
  for (const box of calmBoxes) {
    const id = box.dataset.screen ?? '';
    if (!content.isScreen(id)) continue;
    box.replaceChildren(content.buildScreen(id, ctx));
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', content.describeScreen(id, ctx));
    fitCalm(box);
    calmObserver.observe(box);
  }
}

// ---------- The country and the language ----------
function showCountry(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-country]')) {
    const checked = button.dataset.country === state.country;
    button.setAttribute('aria-checked', String(checked));
    button.tabIndex = checked ? 0 : -1; // one tab stop per radio group, as the ARIA pattern has it
  }
}

function setCountry(next: CountryCode): void {
  if (next === state.country) return;
  state.country = next;
  showCountry();
  renderFacts(true);
  renderCalmScreens();
  world?.setCountry(next, { animate: worldMode && !reducedMotion });
  redraw();
}

async function setLanguage(next: Language): Promise<void> {
  writeStored(storage, storageKeys.language, next); // sign-in then opens in the same language
  const [messages] = await Promise.all([loadMessages(next), loadFonts(next)]);
  state.language = next;
  state.messages = messages;
  applyLanguage(messages);
  const url = new URL(window.location.href);
  if (url.searchParams.has('lang')) {
    url.searchParams.set('lang', next);
    window.history.replaceState(null, '', url);
  }
  renderFacts(false);
  renderCalmScreens();
  world?.refreshScreens();
  world?.rebuild(stableWidth / stableHeight, sides, next === 'ar');
  redraw();
}

// ---------- The scroll driver ----------
let stableHeight = window.innerHeight;
let stableWidth = window.innerWidth;
let target = 0;
let current = 0;
let frame = 0;
let last = 0;

function measure(): void {
  spacer.style.blockSize = `${Math.round(totalLength * stableHeight + stableHeight)}px`;
  target = window.scrollY / stableHeight;
}

function updateCopy(s: number): void {
  for (const { el, range } of blocks) {
    const { opacity, shift } = copyState(s, range, range.index === list.length - 1);
    el.style.opacity = opacity.toFixed(3);
    el.style.setProperty('--shift', shift.toFixed(2));
    el.style.pointerEvents = opacity > 0.6 ? 'auto' : 'none';
  }
  markCurrent(currentStop(s, list));
}

/** Marks the stop the visitor is at, in the lift panel. */
function markCurrent(here: StopId): void {
  if (root.dataset.stop === here) return;
  root.dataset.stop = here;
  for (const link of floorLinks) {
    if (link.dataset.stopLink === here) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
}

// In the calm version, the current stop is the last section whose top has passed the middle of the
// view: a short one scrolled to the top, as the lift panel leaves it, is current too.
let calmFrame = 0;
function markCalmStop(): void {
  calmFrame = 0;
  const page = document.documentElement;
  const atEnd = window.scrollY + window.innerHeight >= page.scrollHeight - 2;
  const sections = blocks.map(({ el, range }) => ({
    id: range.id,
    top: el.getBoundingClientRect().top,
  }));
  markCurrent(stopAtLine(sections, window.innerHeight / 2, atEnd));
}

function loop(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  const diff = target - current;
  current = Math.abs(diff) < 0.0005 ? target : current + diff * (1 - Math.exp(-dt * 7));
  updateCopy(current);
  let busy = false;
  if (world) {
    busy = world.frame(current, list, dt);
    const floor = world.floor();
    floorNumber.textContent = floor === 0 ? 'L' : String(floor);
  }
  // Frames stop as soon as the camera has settled and nothing is changing (§7).
  frame = current !== target || busy ? window.requestAnimationFrame(loop) : 0;
}

/** Draws again after a change: a frame loop in the world, one still frame in the calm version. */
function redraw(): void {
  if (!worldMode) {
    world?.frame(0, list, 0);
    return;
  }
  if (frame) return;
  last = performance.now();
  frame = window.requestAnimationFrame(loop);
}

/** If the world can't start after all, the page becomes the calm version. */
function leaveWorld(): void {
  worldMode = false;
  root.classList.remove('world');
  for (const { el } of blocks) {
    el.style.removeProperty('opacity');
    el.style.removeProperty('--shift');
    el.style.removeProperty('pointer-events');
  }
  spacer.style.removeProperty('block-size');
  renderCalmScreens();
  markCalmStop();
}

function jumpTo(id: StopId, { focus = false } = {}): void {
  const range = byId.get(id);
  if (!range) return;
  if (worldMode) {
    window.scrollTo({ top: arrivalOf(range) * stableHeight, behavior: 'instant' });
    target = window.scrollY / stableHeight;
    redraw();
  } else {
    document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth' });
  }
  if (focus)
    document.querySelector<HTMLElement>(`#${id} :is(h1, h2)`)?.focus({ preventScroll: true });
}

// ---------- The phone menu ----------
function setMenu(open: boolean, { returnFocus = false } = {}): void {
  tools.classList.toggle('is-open', open);
  menuButton.setAttribute('aria-expanded', String(open));
  if (!open && returnFocus) menuButton.focus();
}

menuButton.addEventListener('click', () => {
  const open = menuButton.getAttribute('aria-expanded') !== 'true';
  setMenu(open);
  if (open) tools.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && tools.classList.contains('is-open'))
    setMenu(false, { returnFocus: true });
});
document.addEventListener('pointerdown', (event) => {
  const inside =
    event.target instanceof Node &&
    (tools.contains(event.target) || menuButton.contains(event.target));
  if (!inside) setMenu(false);
});

// ---------- Controls ----------
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-country]')) {
  button.addEventListener('click', () => {
    const country = countries.find((code) => code === button.dataset.country);
    if (country) setCountry(country);
  });
}

// The arrow keys move between the two countries, as in any radio group.
for (const group of document.querySelectorAll<HTMLElement>('[role="radiogroup"]')) {
  group.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const next = state.country === 'SE' ? 'DE' : 'SE';
    setCountry(next);
    group.querySelector<HTMLElement>(`[data-country="${next}"]`)?.focus();
  });
}

languageSelect.addEventListener('change', () => {
  const language = languages.find((code) => code === languageSelect.value);
  if (language) void setLanguage(language);
});

for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-stop-link]')) {
  link.addEventListener('click', (event) => {
    const id = asStop(link.dataset.stopLink);
    if (!id) return;
    event.preventDefault();
    setMenu(false);
    jumpTo(id, { focus: true });
    window.history.replaceState(null, '', `${window.location.search}#${id}`);
  });
}

window.addEventListener('hashchange', () => {
  const id = asStop(window.location.hash.slice(1));
  if (id) jumpTo(id, { focus: true });
});

// Tabbing into copy the camera isn't at takes the camera there, so focus is never on hidden text.
required<HTMLElement>('.copy').addEventListener('focusin', (event) => {
  if (!worldMode) return;
  const block =
    event.target instanceof Element ? event.target.closest<HTMLElement>('[data-stop]') : null;
  const id = asStop(block?.dataset.stop);
  if (block && id && Number(block.style.opacity) < 0.5) jumpTo(id);
});
// The footer shows at the close; reaching it by keyboard goes there.
required<HTMLElement>('[data-foot]').addEventListener('focusin', () => {
  if (worldMode && root.dataset.stop !== 'close') jumpTo('close');
});

window.addEventListener(
  'scroll',
  () => {
    if (!worldMode) {
      calmFrame ||= window.requestAnimationFrame(markCalmStop);
      return;
    }
    target = window.scrollY / stableHeight;
    redraw();
  },
  { passive: true },
);

window.addEventListener('resize', () => {
  // Phones resize the view as the address bar slides; only a real change lays things out again.
  if (window.innerWidth === stableWidth && Math.abs(window.innerHeight - stableHeight) <= 160)
    return;
  stableWidth = window.innerWidth;
  stableHeight = window.innerHeight;
  if (worldMode) measure();
  world?.resize(stableWidth, stableHeight);
  world?.rebuild(stableWidth / stableHeight, sides, state.language === 'ar');
  redraw();
});

// ---------- Start ----------
async function loadWorld(loaded: Content, messages: Messages, webgl2: boolean): Promise<void> {
  // The calm version shows one still frame of the tower, unless the visitor is saving data.
  if (!webgl2 || saveData) return;
  try {
    const { createWorld } = await import('./world/index.ts');
    world = createWorld({
      canvas: required<HTMLCanvasElement>('[data-world]'),
      screensHost: required<HTMLElement>('[data-screens]'),
      country: state.country,
      still: !worldMode,
      screen: (id) => loaded.buildScreen(id, screenContext(state.messages ?? messages)),
    });
  } catch {
    if (worldMode) leaveWorld();
    return;
  }
  world.resize(stableWidth, stableHeight);
  world.rebuild(stableWidth / stableHeight, sides, state.language === 'ar');
  redraw();
  world.ready();
}

async function start(): Promise<void> {
  showCountry();
  void loadFonts(state.language).finally(() => root.classList.remove('is-loading-fonts'));
  if (worldMode) {
    measure();
    if (address.stop) jumpTo(address.stop);
    current = target;
    updateCopy(current);
  }

  let messages: Messages;
  try {
    messages = await loadMessages(state.language);
    state.messages = messages;
    // English is in the page already; another language replaces it before it's shown.
    if (state.language !== 'en') applyLanguage(messages);
  } finally {
    root.classList.remove('is-translating');
  }

  // After the first paint: the facts and screens, then the world.
  await new Promise((resolve) => window.requestAnimationFrame(() => window.setTimeout(resolve, 0)));
  const webgl2 = canUseWebGL2();
  if (worldMode && !webgl2) leaveWorld();
  const loaded = await import('./content.ts');
  content = loaded;
  renderFacts(false);
  renderCalmScreens();
  if (!worldMode && address.stop) jumpTo(address.stop);
  await loadWorld(loaded, messages, webgl2);
}

void start();
