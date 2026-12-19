// Serves the built client from dist/client only (SPEC-platform §5.4, SEC-4): the website at `/`
// (SPEC-website §10.1) and the React app everywhere else.
// The plugin only adds reply.sendFile (`serve: false`). The routes are our own, so they carry
// an access declaration like every other route (§5.2).
import { readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { pathOnly } from '../logger.ts';
import { isAppRoute } from './errors.ts';

const assetsFolder = `${sep}assets${sep}`;

/** The two HTML pages. They're pages, not built files, so requests for them always count (RATE-1). */
const pages = new Set(['/index.html', '/website.html']);

/**
 * The URL paths of the built files, e.g. `/assets/index-abc123.js` and `/theme-init.js`, read once
 * at startup (the build doesn't change while the server runs). The HTML pages and dotfiles aren't
 * listed: the pages count as page loads, and dotfiles are never served.
 */
export function listStaticFiles(clientDir: string): ReadonlySet<string> {
  const files = new Set<string>();
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const urlPath = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(join(dir, entry.name), urlPath);
      else if (!pages.has(urlPath)) files.add(urlPath);
    }
  };
  walk(clientDir, '');
  return files;
}

export async function registerClient(app: FastifyInstance, clientDir: string): Promise<void> {
  await app.register(fastifyStatic, {
    root: clientDir,
    serve: false,
    index: false, // index.html is only served by the SPA fallback, with no-cache
    dotfiles: 'ignore', // /.env and friends are 404s
    list: false,
    cacheControl: false, // set below instead
    // The build writes .br and .gz copies of the text files (scripts/precompress.ts), sent to
    // clients that accept them (SPEC-website §7). They're static files with no secrets and nothing
    // from the request in them, so compressing them can't leak anything (BREACH).
    preCompressed: true,
    setHeaders(reply, filePath) {
      // Vite puts content-hashed files in /assets/, so they can be cached for good.
      void reply.header(
        'cache-control',
        filePath.includes(assetsFolder) ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  });

  // `/` is the website, a page of its own with no React (SPEC-website §10.1). The app's links back
  // to it load the page in full.
  app.get('/', { config: { access: 'public' } }, (_request, reply) =>
    reply.header('cache-control', 'no-cache').sendFile('website.html'),
  );

  // Any other GET is a file from dist/client. App routes (no dot, e.g. /customers/42) can't be
  // files, so they go straight to the 404 handler, which serves the React app. Missing files fall
  // through to it too, and paths that try to leave dist/client (`..`) are refused by the file sender.
  app.get<{ Params: { '*': string } }>('/*', { config: { access: 'public' } }, (request, reply) =>
    isAppRoute(pathOnly(request.url)) ? reply.callNotFound() : reply.sendFile(request.params['*']),
  );
}
