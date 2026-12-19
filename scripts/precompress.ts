// Run by the build (vite.config.ts): writes a Brotli (.br) and a gzip (.gz) copy next to each text
// file in dist/client, which the server sends to browsers that accept them (src/server/http/static.ts).
// Compressing once at build time costs the server nothing per request (SPEC-website §7).
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

/** Text files worth compressing. Fonts and images are compressed already. */
const textTypes = new Set(['.html', '.js', '.css', '.svg', '.json', '.txt', '.webmanifest']);

/** Below this a file fits in one packet anyway, and the copies aren't worth having. */
export const smallestWorthCompressing = 1024;

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

/** Writes the copies, and returns the files it compressed. A copy that isn't smaller isn't kept. */
export function precompress(dir: string): string[] {
  const done: string[] = [];
  for (const file of filesUnder(dir)) {
    if (!textTypes.has(extname(file)) || statSync(file).size < smallestWorthCompressing) continue;
    const content = readFileSync(file);
    const brotli = brotliCompressSync(content, {
      params: {
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
        [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
        [constants.BROTLI_PARAM_SIZE_HINT]: content.length,
      },
    });
    const gzip = gzipSync(content, { level: 9 });
    if (brotli.length < content.length) writeFileSync(`${file}.br`, brotli);
    if (gzip.length < content.length) writeFileSync(`${file}.gz`, gzip);
    done.push(file);
  }
  return done;
}
