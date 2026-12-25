// T09: checks the design tokens in tokens.css.
// - Every design defines the same tokens, and dark mode only overrides colours.
// - The designs in tokens.css are exactly the ones in designs.ts.
// - Every colour pair the interface uses meets WCAG 2.2 AA in all ten design and mode combinations:
//   4.5:1 for text, 3:1 for icons, chart marks, focus rings and input borders (SC 1.4.3, 1.4.11).
// - No stylesheet loads anything from another origin (fonts are self-hosted, CSP font-src 'self').
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultDesign, designs, isDesign } from './designs.ts';

type Tokens = Record<string, string>;
type Mode = 'light' | 'dark';

const stylesDir = new URL('./', import.meta.url);
const source = readFileSync(new URL('tokens.css', stylesDir), 'utf8');

function parseTokens(css: string): Map<string, Record<Mode, Tokens>> {
  const sets = new Map<string, Record<Mode, Tokens>>();
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const rule of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const declarations: Tokens = {};
    for (const declaration of (rule[2] ?? '').split(';')) {
      const colon = declaration.indexOf(':');
      if (colon < 0) continue;
      const name = declaration.slice(0, colon).trim();
      if (!name.startsWith('--'))
        throw new Error(`tokens.css holds only custom properties: ${name}`);
      declarations[name.slice(2)] = declaration.slice(colon + 1).trim();
    }
    for (const selector of (rule[1] ?? '').split(',').map((s) => s.trim())) {
      const match = /^:root(?:\[data-design='([a-z]+)'\]|(:not\(\[data-design\]\)))(\.dark)?$/.exec(
        selector,
      );
      if (!match) throw new Error(`Unexpected selector in tokens.css: ${selector}`);
      const design = match[2] ? 'default' : (match[1] ?? '');
      const mode: Mode = match[3] ? 'dark' : 'light';
      const set = sets.get(design) ?? { light: {}, dark: {} };
      Object.assign(set[mode], declarations);
      sets.set(design, set);
    }
  }
  return sets;
}

const sets = parseTokens(source);

function resolved(design: string, mode: Mode): Tokens {
  const set = sets.get(design);
  if (!set) throw new Error(`No tokens for ${design}`);
  return mode === 'dark' ? { ...set.light, ...set.dark } : set.light;
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

// What a transparent surface actually sits on.
const sitsOn: Record<string, string> = {
  'card-border': 'card',
  'table-head': 'card',
  sidebar: 'background',
  'sidebar-item': 'sidebar',
  'sidebar-border': 'sidebar',
};

function colour(tokens: Tokens, name: string): string {
  const value = tokens[name];
  if (value === undefined) throw new Error(`Missing token --${name}`);
  if (value === 'transparent') {
    const below = sitsOn[name];
    if (!below) throw new Error(`--${name} is transparent, but nothing says what it sits on`);
    return colour(tokens, below);
  }
  if (!/^#[0-9a-f]{6}$/.test(value)) throw new Error(`--${name} must be a 6-digit hex colour`);
  return value;
}

const text = 4.5;
const graphic = 3;
const pairs: [foreground: string, background: string, minimum: number][] = [
  ['foreground', 'background', text],
  ['foreground', 'card', text],
  ['foreground', 'muted', text],
  ['card-foreground', 'card', text],
  ['popover-foreground', 'popover', text],
  ['secondary-foreground', 'secondary', text],
  ['accent-foreground', 'accent', text],
  ['muted-foreground', 'background', text],
  ['muted-foreground', 'card', text],
  ['muted-foreground', 'muted', text],
  ['muted-foreground', 'table-head', text],
  ['primary-foreground', 'primary', text],
  ['destructive-foreground', 'destructive', text],
  ['link', 'card', text],
  ['link', 'info-soft', text],
  ['sidebar-foreground', 'sidebar', text],
  ['sidebar-foreground', 'sidebar-item', text],
  ['sidebar-accent-foreground', 'sidebar-accent', text],
  ['sidebar-primary-foreground', 'sidebar-primary', text],
  ['muted-foreground', 'sidebar', text],
  ['avatar-foreground', 'avatar', text],
  ['success', 'success-soft', text],
  ['warning', 'warning-soft', text],
  ['danger', 'danger-soft', text],
  ['info', 'info-soft', text],
  ['status-open', 'status-open-soft', text],
  // The calendar's hour grid (T48): what's written on an appointment, and on one with a warning.
  ['card-foreground', 'info-soft', text],
  ['card-foreground', 'warning-soft', text],
  ['info', 'card', graphic],
  ['warning', 'card', graphic],
  ['success', 'card', text],
  ['danger', 'card', text],
  ['danger', 'background', text],
  ['chart-axis', 'card', text],
  ['ring', 'background', graphic],
  ['ring', 'card', graphic],
  ['input', 'card', graphic],
  ['input', 'background', graphic],
  ['brand-mark-foreground', 'brand-mark', graphic],
  // The 2FA QR code: far above the minimum, since a camera reads it, not a person.
  ['qr-ink', 'qr-plate', 15],
  ...['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5'].map(
    (chart): [string, string, number] => [chart, 'card', graphic],
  ),
  ...[1, 2, 3, 4].flatMap((n): [string, string, number][] => [
    // Figure tiles: text on the tile, the tone on the card (markers, sparklines, coloured figures).
    ['foreground', `tone-${n}-tile`, text],
    ['muted-foreground', `tone-${n}-tile`, text],
    ['success', `tone-${n}-tile`, text],
    ['danger', `tone-${n}-tile`, text],
    [`tone-${n}`, 'card', graphic],
  ]),
];

// Icon chips: a tinted chip with the tone as the icon, or (Classic) a solid badge with a light icon.
function chipPairs(tokens: Tokens): [string, string, number][] {
  return [1, 2, 3, 4].map((n) =>
    tokens[`tone-${n}`] === tokens[`tone-${n}-soft`]
      ? ['badge-foreground', `tone-${n}`, graphic]
      : [`tone-${n}`, `tone-${n}-soft`, graphic],
  );
}

describe('design tokens', () => {
  it('writes red text in --danger: --destructive is a button’s own red, too dark to read in dark mode', () => {
    for (const file of readdirSync(stylesDir).filter((name) => name.endsWith('.css'))) {
      const css = readFileSync(new URL(file, stylesDir), 'utf8');
      expect(css.match(/(?<![\w-])color: var\(--destructive\)/g), file).toBeNull();
    }
  });

  it('defines the designs in designs.ts, and the default design for <html> without data-design', () => {
    expect([...sets.keys()].filter((d) => d !== 'default').sort()).toEqual([...designs].sort());
    expect(sets.get('default')).toEqual(sets.get(defaultDesign));
    expect(isDesign('sky')).toBe(true);
    expect(isDesign('neon')).toBe(false);
    expect(isDesign(undefined)).toBe(false);
  });

  it('gives every design the same tokens, and dark mode only overrides existing colour tokens', () => {
    const reference = Object.keys(resolved(defaultDesign, 'light')).sort();
    for (const design of designs) {
      expect(Object.keys(resolved(design, 'light')).sort(), design).toEqual(reference);
      const darkOnly = Object.keys(sets.get(design)?.dark ?? {});
      expect(darkOnly.length, `${design} has a dark block`).toBeGreaterThan(0);
      for (const name of darkOnly) {
        expect(reference, `${design} dark --${name}`).toContain(name);
      }
    }
  });

  describe.each(
    designs.flatMap((design) => (['light', 'dark'] as const).map((mode) => ({ design, mode }))),
  )('$design, $mode', ({ design, mode }) => {
    const tokens = resolved(design, mode);
    it.each([...pairs, ...chipPairs(tokens)])('--%s on --%s reaches %s:1', (fg, bg, minimum) => {
      expect(contrast(colour(tokens, fg), colour(tokens, bg))).toBeGreaterThanOrEqual(minimum);
    });
  });
});

describe('stylesheets', () => {
  const stylesheets = readdirSync(stylesDir).filter((file) => file.endsWith('.css'));

  it('load nothing from another origin', () => {
    expect(stylesheets).toContain('app.css');
    for (const file of stylesheets) {
      const css = readFileSync(new URL(file, stylesDir), 'utf8');
      expect(css, file).not.toMatch(/(?:url\(|@import)\s*['"]?(?:https?:)?\/\//i);
    }
  });
});
