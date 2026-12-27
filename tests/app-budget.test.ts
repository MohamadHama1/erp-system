// scripts/app-budget.ts (SPEC-platform §8.7) on a small made-up build: it follows the page's links
// and the scripts' imports, adds the largest language's texts, and reports what's over.
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { firstLoadBudget, maxScripts, measureApp } from '../scripts/app-budget.ts';

let build = '';

/** Random bytes don't compress, so a file's size is what it adds. */
function makeBuild({ appBytes = 1_000, sharedBytes = 1_000, scripts = 0 } = {}): string {
  build = mkdtempSync(join(tmpdir(), 'app-budget-'));
  mkdirSync(join(build, 'assets'));
  const file = (name: string, content: string | Buffer) =>
    writeFileSync(join(build, name), content);
  const more = Array.from({ length: scripts }, (_, i) => `more-${i}.js`);
  file(
    'index.html',
    `<!doctype html><html><head>
    <script src="/theme-init.js"></script>
    <script src="/early.js" data-ar="/assets/ar-1.js" data-en="/assets/en-2.js"></script>
    <script type="module" crossorigin src="/assets/app-3.js"></script>
    ${more.map((name) => `<link rel="modulepreload" href="/assets/${name}">`).join('\n')}
    <link rel="stylesheet" crossorigin href="/assets/app-4.css">
    </head><body></body></html>`,
  );
  file('theme-init.js', '(function(){})();');
  file('early.js', '(function(){})();');
  file('assets/app-3.js', `import{s}from"./shared-5.js";const p=()=>import(\`./page-6.js\`);`);
  file('assets/shared-5.js', randomBytes(sharedBytes));
  file('assets/page-6.js', randomBytes(300_000)); // loaded later, so not counted
  file('assets/app-4.css', randomBytes(appBytes));
  file('assets/ar-1.js', randomBytes(8_000));
  file('assets/en-2.js', randomBytes(5_000));
  for (const name of more) file(`assets/${name}`, 'export{};');
  return build;
}

afterEach(() => rmSync(build, { recursive: true, force: true }));

describe('the size of the first load', () => {
  it('counts the page, its scripts with what they import, its styles and the largest texts', () => {
    const { firstLoad, scripts, problems } = measureApp(makeBuild());
    expect(problems).toEqual([]);
    expect(firstLoad).toBeGreaterThan(10_000);
    expect(firstLoad).toBeLessThan(11_000);
    expect(scripts).toBe(4);
  });

  it('fails a first load over its limit, also when a script it imports is what grew', () => {
    const { problems } = measureApp(makeBuild({ sharedBytes: firstLoadBudget }));
    expect(problems).toEqual([expect.stringMatching(/^The first load is .* KB, over its .* KB/)]);
  });

  it('fails a page that has to fetch too many scripts before it can show anything', () => {
    const { problems } = measureApp(makeBuild({ scripts: maxScripts }));
    expect(problems).toEqual([expect.stringMatching(/^The first load has \d+ scripts/)]);
  });

  it('fails a missing build', () => {
    build = mkdtempSync(join(tmpdir(), 'app-budget-'));
    expect(measureApp(build).problems).toEqual([
      'No index.html in the build: run `pnpm build` first.',
    ]);
  });
});
