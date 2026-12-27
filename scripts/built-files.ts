// What a built page loads, for the size limits (website-budget.ts and app-budget.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

export const kB = 1024;

export const compressed = (path: string) => gzipSync(readFileSync(path), { level: 9 }).length;

/** What a pattern's first group finds in a page, one for each link. */
export const linked = (html: string, pattern: RegExp) =>
  [...html.matchAll(pattern)].flatMap((match) => (match[1] ? [match[1]] : []));

/** The addresses of a page's scripts, those it preloads, and its stylesheets, without the first `/`. */
export const linksOf = (html: string) => ({
  scripts: linked(html, /<script\b[^>]*\bsrc="\/([^"]+)"/g),
  preloaded: linked(html, /<link\b[^>]*\brel="modulepreload"[^>]*\bhref="\/([^"]+)"/g),
  styles: linked(html, /<link\b[^>]*\brel="stylesheet"[^>]*\bhref="\/([^"]+)"/g),
});

/** The files a script imports, statically or (with `lazy`) through import(), by their names. */
export function importsOf(source: string, lazy: boolean): string[] {
  const pattern = lazy
    ? /import\(\s*["'`]\.\/([\w.-]+\.js)["'`]\s*\)/g
    : /(?:\bfrom|\bimport)\s*["'`]\.\/([\w.-]+\.js)["'`]/g;
  return [...source.matchAll(pattern)].flatMap((match) => (match[1] ? [match[1]] : []));
}

/** A script and everything it imports statically, as paths in the assets folder. */
export function withStaticImports(
  assets: string,
  name: string,
  seen = new Set<string>(),
): Set<string> {
  if (seen.has(name)) return seen;
  seen.add(name);
  for (const imported of importsOf(readFileSync(join(assets, name), 'utf8'), false)) {
    withStaticImports(assets, imported, seen);
  }
  return seen;
}

/** The scripts in the assets folder that a page needs before it runs, by their names. */
export function scriptsOf(assets: string, sources: readonly string[]): Set<string> {
  const names = new Set<string>();
  for (const src of sources) {
    if (src.startsWith('assets/')) withStaticImports(assets, src.slice('assets/'.length), names);
  }
  return names;
}
