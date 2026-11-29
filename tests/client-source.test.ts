// Source checks for the client (T10, SPEC-platform §8.3):
// - RTL: only logical layout, so Arabic mirrors. Physical Tailwind utilities (ml-, pr-, left-,
//   text-right…) and physical CSS properties (margin-left, right:, text-align: left…) fail.
// - Translations: no visible text written straight into components. JSX text and text attributes
//   (aria-label, title, placeholder, alt) must come from t().
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const clientDir = new URL('../src/client/', import.meta.url);

function filesUnder(dir: string, extensions: string[]): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path, extensions);
    return extensions.some((ext) => name.endsWith(ext)) && !name.includes('.test.') ? [path] : [];
  });
}

const root = clientDir.pathname.replace(/^\/([a-z]:)/i, '$1');
const sources = filesUnder(root, ['.tsx', '.ts']);
const stylesheets = filesUnder(root, ['.css']);

const physicalUtility =
  /(?<![\w-])(?:-?m[lr]|p[lr]|left|right|border-[lr]|rounded-(?:[lr]|tl|tr|bl|br)|scroll-[mp][lr]|inset-[lr])-[\w[\].%/-]+|(?<![\w-])(?:text|float|clear)-(?:left|right)(?![\w-])/g;
const physicalCss =
  /(?:margin|padding|border|inset|scroll-margin|scroll-padding)-(?:left|right)\s*:|(?<![\w-])(?:left|right)\s*:|text-align\s*:\s*(?:left|right)|float\s*:\s*(?:left|right)|border-(?:top|bottom)-(?:left|right)-radius/g;

const jsxText = />\s*([^\s<>{}][^<>{}]*?[A-Za-zÀ-ÿ؀-ۿ][^<>{}]*?)\s*<\//g;
const textAttribute = /\b(?:aria-label|title|placeholder|alt)="[^"]*[A-Za-z][^"]*"/g;

function findings(files: string[], pattern: RegExp, prepare: (text: string) => string = (t) => t) {
  return files.flatMap((file) => {
    const text = prepare(readFileSync(file, 'utf8'));
    return [...text.matchAll(pattern)].map((m) => `${relative(root, file)}: ${m[0]}`);
  });
}

// Class names live in string literals; comments may mention physical words freely.
const withoutComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('client source', () => {
  it('finds the files to check', () => {
    expect(sources.length).toBeGreaterThan(10);
    expect(stylesheets.length).toBeGreaterThanOrEqual(3);
  });

  it('uses only logical (RTL-safe) Tailwind utilities', () => {
    const classStrings = (text: string) =>
      [...withoutComments(text).matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)]
        .map((m) => m[2])
        .join('\n');
    expect(findings(sources, physicalUtility, classStrings)).toEqual([]);
  });

  it('uses only logical (RTL-safe) CSS properties', () => {
    expect(findings(stylesheets, physicalCss, withoutComments)).toEqual([]);
  });

  it('writes no visible text straight into components', () => {
    const tsx = sources.filter((file) => file.endsWith('.tsx'));
    expect(findings(tsx, jsxText, withoutComments)).toEqual([]);
    expect(findings(tsx, textAttribute, withoutComments)).toEqual([]);
  });

  it('catches what it should (self-check)', () => {
    expect('ml-2 pr-4 text-right left-0'.match(physicalUtility)).toHaveLength(4);
    expect('ms-2 pe-4 text-end start-0 text-left-ish'.match(physicalUtility)).toBeNull();
    expect('margin-left: 0; right: 4px; text-align: right'.match(physicalCss)).toHaveLength(3);
    expect('margin-inline-start: 0; inset-inline-end: 4px'.match(physicalCss)).toBeNull();
    expect('<h2 className="x">Save invoice</h2>'.match(jsxText)).toHaveLength(1);
    expect('<span>العربية</span>'.match(jsxText)).toHaveLength(1);
    expect('<h2>{t("platform.app.name")}</h2> <b>{count}</b>'.match(jsxText)).toBeNull();
    expect('<button aria-label="Close">'.match(textAttribute)).toHaveLength(1);
    expect('<button aria-label={t("x")}>'.match(textAttribute)).toBeNull();
  });
});
