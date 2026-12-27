// `pnpm check:app` (SPEC-platform §8.7): after `pnpm build`, fails when the app's first load grows
// over its limit: the page, its scripts and what they import, its stylesheet and one language's texts.
// It also fails when that's too many files: on a slow network each one waits for its turn. Until T53
// it was 33 files, and that cost more time than their size.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compressed, kB, linked, linksOf, scriptsOf } from './built-files.ts';

export const firstLoadBudget = 205 * kB;
export const maxScripts = 6;

export interface AppReport {
  readonly firstLoad: number;
  readonly scripts: number;
  readonly problems: string[];
}

export function measureApp(buildDir: string): AppReport {
  const page = join(buildDir, 'index.html');
  if (!existsSync(page)) {
    const problems = ['No index.html in the build: run `pnpm build` first.'];
    return { firstLoad: 0, scripts: 0, problems };
  }
  const html = readFileSync(page, 'utf8');
  const { scripts, preloaded, styles } = linksOf(html);
  const plain = scripts.filter((src) => !src.startsWith('assets/'));
  const modules = [...scriptsOf(join(buildDir, 'assets'), [...scripts, ...preloaded])];
  const texts = linked(html, /\bdata-\w+="\/(assets\/[\w.-]+\.js)"/g).map((src) =>
    compressed(join(buildDir, src)),
  );
  const files = [
    page,
    ...[...plain, ...styles].map((src) => join(buildDir, src)),
    ...modules.map((name) => join(buildDir, 'assets', name)),
  ];
  const firstLoad = files.reduce((sum, file) => sum + compressed(file), Math.max(0, ...texts));

  const count = plain.length + modules.length;
  const problems: string[] = [];
  if (firstLoad > firstLoadBudget) {
    problems.push(
      `The first load is ${(firstLoad / kB).toFixed(1)} KB, over its ${firstLoadBudget / kB} KB limit.`,
    );
  }
  if (count > maxScripts) {
    problems.push(`The first load has ${count} scripts, and ${maxScripts} is the limit.`);
  }
  if (texts.length === 0) problems.push('The page names no texts to load early.');
  return { firstLoad, scripts: count, problems };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { firstLoad, scripts, problems } = measureApp(resolve('dist/client'));
  console.log(`first load ${(firstLoad / kB).toFixed(1)} KB of ${firstLoadBudget / kB} KB`);
  console.log(`scripts    ${scripts} of ${maxScripts}`);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
}
