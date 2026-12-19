// scripts/website-budget.ts (SPEC-website §7) on a small made-up build: it follows the page's links
// and the scripts' imports, counts the first paint and the world apart, and reports what's over.
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { budgets, measureWebsite } from '../scripts/website-budget.ts';

let build = '';

function makeBuild({ worldBytes }: { worldBytes: number }): string {
  build = mkdtempSync(join(tmpdir(), 'website-budget-'));
  mkdirSync(join(build, 'assets'));
  const file = (name: string, content: string | Buffer) =>
    writeFileSync(join(build, name), content);
  file(
    'website.html',
    `<!doctype html><html><head>
    <script src="/website-init.js"></script>
    <script type="module" crossorigin src="/assets/website-a.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/timeline-b.js">
    <link rel="stylesheet" crossorigin href="/assets/website-c.css">
    <link rel="preload" href="/assets/manrope-latin-d.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="preload" href="/assets/readex-latin-e.woff2" as="font" type="font/woff2" crossorigin>
    </head><body></body></html>`,
  );
  file('website-init.js', '(function(){})();');
  file('assets/website-a.js', 'import{t}from"./timeline-b.js";import(`./world-f.js`);');
  file('assets/timeline-b.js', 'export const t=1;');
  file('assets/website-c.css', 'src:url(/assets/readex-pro-arabic-wght-normal-g.woff2)');
  file('assets/manrope-latin-d.woff2', Buffer.alloc(20 * 1024));
  file('assets/readex-latin-e.woff2', Buffer.alloc(30 * 1024));
  file('assets/readex-pro-arabic-wght-normal-g.woff2', Buffer.alloc(20 * 1024));
  file('assets/world-f.js', `import{t}from"./timeline-b.js";import"./three-h.js";`);
  file('assets/three-h.js', randomBytes(worldBytes)); // random bytes don't compress
  return build;
}

afterEach(() => rmSync(build, { recursive: true, force: true }));

describe('the website budget', () => {
  it('counts the first paint and the world apart, and passes a build within budget', () => {
    const { sizes, problems } = measureWebsite(makeBuild({ worldBytes: 20_000 }));
    expect(problems).toEqual([]);
    expect(sizes.firstPaint).toBeGreaterThan(0);
    expect(sizes.firstPaint).toBeLessThan(2_000); // the world's three-h.js isn't in it
    expect(sizes.world).toBeGreaterThan(15_000);
    expect(sizes.latinFonts).toBe(50 * 1024);
    expect(sizes.arabicFont).toBe(20 * 1024);
  });

  it('fails a world over its budget', () => {
    const { problems } = measureWebsite(makeBuild({ worldBytes: budgets.world + 20_000 }));
    expect(problems).toEqual([expect.stringMatching(/^world is .* over its 160 KB budget\.$/)]);
  });

  it('fails a missing build', () => {
    build = mkdtempSync(join(tmpdir(), 'website-budget-'));
    expect(measureWebsite(build).problems).toEqual([
      'No website.html in the build: run `pnpm build` first.',
    ]);
  });
});
