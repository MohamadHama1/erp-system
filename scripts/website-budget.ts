// `pnpm check:website` (SPEC-website §7): after `pnpm build`, fails when the website breaks a size
// budget. The first paint (the page, its init script, its stylesheet, its entry script and what that
// imports) stays within 40 KB compressed, the 3D world within 160 KB, and the fonts within their sizes.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const kB = 1024;

export const budgets = {
  firstPaint: 40 * kB,
  world: 160 * kB,
  latinFonts: 56 * kB,
  arabicFont: 23 * kB,
} as const;

export interface Report {
  readonly sizes: Record<keyof typeof budgets, number>;
  readonly problems: string[];
}

const compressed = (path: string) => gzipSync(readFileSync(path), { level: 9 }).length;

/** The files a script imports, statically or (with `lazy`) through import(), by their names. */
function importsOf(source: string, lazy: boolean): string[] {
  const pattern = lazy
    ? /import\(\s*["'`]\.\/([\w.-]+\.js)["'`]\s*\)/g
    : /(?:\bfrom|\bimport)\s*["'`]\.\/([\w.-]+\.js)["'`]/g;
  return [...source.matchAll(pattern)].flatMap((match) => (match[1] ? [match[1]] : []));
}

/** A script and everything it imports statically, as paths in the assets folder. */
function withStaticImports(assets: string, name: string, seen = new Set<string>()): Set<string> {
  if (seen.has(name)) return seen;
  seen.add(name);
  for (const imported of importsOf(readFileSync(join(assets, name), 'utf8'), false)) {
    withStaticImports(assets, imported, seen);
  }
  return seen;
}

export function measureWebsite(buildDir: string): Report {
  const problems: string[] = [];
  const page = join(buildDir, 'website.html');
  if (!existsSync(page)) {
    return {
      sizes: { firstPaint: 0, world: 0, latinFonts: 0, arabicFont: 0 },
      problems: ['No website.html in the build: run `pnpm build` first.'],
    };
  }
  const html = readFileSync(page, 'utf8');
  const linked = (pattern: RegExp) =>
    [...html.matchAll(pattern)].flatMap((match) => (match[1] ? [match[1]] : []));
  const scripts = linked(/<script\b[^>]*\bsrc="\/([^"]+)"/g);
  const styles = linked(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="\/([^"]+)"/g);
  const preloadedScripts = linked(/<link\b[^>]*\brel="modulepreload"[^>]*\bhref="\/([^"]+)"/g);
  const fonts = linked(/<link\b[^>]*\brel="preload"[^>]*\bhref="\/([^"]+\.woff2)"/g);

  const assets = join(buildDir, 'assets');
  const entry = scripts.find((src) => src.startsWith('assets/'));
  const firstPaintScripts = new Set<string>();
  for (const src of [entry, ...preloadedScripts]) {
    if (src?.startsWith('assets/'))
      withStaticImports(assets, src.slice('assets/'.length), firstPaintScripts);
  }
  const firstPaintFiles = [
    page,
    ...scripts.filter((src) => !src.startsWith('assets/')).map((src) => join(buildDir, src)),
    ...styles.map((href) => join(buildDir, href)),
    ...[...firstPaintScripts].map((name) => join(assets, name)),
  ];
  const firstPaint = firstPaintFiles.reduce((sum, file) => sum + compressed(file), 0);

  // The world: the lazy chunk the entry loads, and what it imports that the first paint doesn't.
  const lazy = [...firstPaintScripts].flatMap((name) =>
    importsOf(readFileSync(join(assets, name), 'utf8'), true),
  );
  const worldChunk = lazy.find((name) => name.startsWith('world-'));
  if (!worldChunk) problems.push('The website loads no world-*.js chunk.');
  const worldFiles = worldChunk
    ? [...withStaticImports(assets, worldChunk)].filter((name) => !firstPaintScripts.has(name))
    : [];
  const world = worldFiles.reduce((sum, name) => sum + compressed(join(assets, name)), 0);

  if (fonts.length !== 2)
    problems.push(`Expected two preloaded Latin fonts, found ${fonts.length}.`);
  const latinFonts = fonts.reduce((sum, href) => sum + statSync(join(buildDir, href)).size, 0);
  const css = styles.map((href) => readFileSync(join(buildDir, href), 'utf8')).join('\n');
  const arabic = /url\(\/?(assets\/readex-pro-arabic-wght-normal-[\w-]+\.woff2)\)/.exec(css)?.[1];
  if (!arabic) problems.push('The stylesheet has no Arabic Readex Pro font.');
  const arabicFont = arabic ? statSync(join(buildDir, arabic)).size : 0;

  const sizes = { firstPaint, world, latinFonts, arabicFont };
  for (const [name, size] of Object.entries(sizes) as [keyof typeof budgets, number][]) {
    if (size > budgets[name]) {
      problems.push(
        `${name} is ${(size / kB).toFixed(1)} KB, over its ${budgets[name] / kB} KB budget.`,
      );
    }
  }
  return { sizes, problems };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { sizes, problems } = measureWebsite(resolve('dist/client'));
  for (const [name, size] of Object.entries(sizes) as [keyof typeof budgets, number][]) {
    console.log(
      `${name.padEnd(12)} ${(size / kB).toFixed(1).padStart(6)} KB of ${budgets[name] / kB} KB`,
    );
  }
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
}
