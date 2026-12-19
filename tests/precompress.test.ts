// scripts/precompress.ts: the build's compressed copies of the client's text files.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { precompress, smallestWorthCompressing } from '../scripts/precompress.ts';

let dir = '';
const text = 'const message = "hello";\n'.repeat(200);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'precompress-'));
  mkdirSync(join(dir, 'assets'));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('precompress', () => {
  it('writes .br and .gz copies of text files, in every folder, that unpack to the file', () => {
    writeFileSync(join(dir, 'website.html'), `<!doctype html>${text}`);
    writeFileSync(join(dir, 'assets', 'world-abc.js'), text);
    precompress(dir);
    for (const file of ['website.html', 'assets/world-abc.js']) {
      const original = readFileSync(join(dir, file));
      expect(brotliDecompressSync(readFileSync(join(dir, `${file}.br`)))).toEqual(original);
      expect(gunzipSync(readFileSync(join(dir, `${file}.gz`)))).toEqual(original);
    }
  });

  it('leaves fonts, images and small files alone', () => {
    writeFileSync(join(dir, 'assets', 'manrope.woff2'), text);
    writeFileSync(join(dir, 'assets', 'tiny.js'), 'x'.repeat(smallestWorthCompressing - 1));
    expect(precompress(dir)).toEqual([]);
    expect(existsSync(join(dir, 'assets', 'manrope.woff2.br'))).toBe(false);
    expect(existsSync(join(dir, 'assets', 'tiny.js.gz'))).toBe(false);
  });

  it("doesn't keep a copy that is no smaller than the file", () => {
    writeFileSync(join(dir, 'noise.txt'), randomBytes(2048)); // random bytes don't compress
    expect(precompress(dir)).toEqual([join(dir, 'noise.txt')]);
    expect(existsSync(join(dir, 'noise.txt.br'))).toBe(false);
    expect(existsSync(join(dir, 'noise.txt.gz'))).toBe(false);
  });
});
