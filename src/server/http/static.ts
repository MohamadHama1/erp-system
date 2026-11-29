// Serves the built React app from dist/client only (SPEC-platform §5.4, SEC-4).
// The plugin only adds reply.sendFile (`serve: false`). The routes are our own, so they carry
// an access declaration like every other route (§5.2).
import { readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { pathOnly } from '../logger.ts';
import { isAppRoute } from './errors.ts';

const assetsFolder = `${sep}assets${sep}`;

/**
 * The URL paths of the built files, e.g. `/assets/index-abc123.js` and `/theme-init.js`, read once
 * at startup (the build doesn't change while the server runs). index.html is the page itself and
 * dotfiles are never served, so neither is listed.
 */
export function listStaticFiles(clientDir: string): ReadonlySet<string> {
  const files = new Set<string>();
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const urlPath = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(join(dir, entry.name), urlPath);
      else if (urlPath !== '/index.html') files.add(urlPath);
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
    setHeaders(reply, filePath) {
      // Vite puts content-hashed files in /assets/, so they can be cached for good.
      void reply.header(
        'cache-control',
        filePath.includes(assetsFolder) ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  });

  // `/` is the app itself.
  app.get('/', { config: { access: 'public' } }, (_request, reply) =>
    reply.header('cache-control', 'no-cache').sendFile('index.html'),
  );

  // Any other GET is a file from dist/client. App routes (no dot, e.g. /customers/42) can't be
  // files, so they go straight to the 404 handler, which serves the React app. Missing files fall
  // through to it too, and paths that try to leave dist/client (`..`) are refused by the file sender.
  app.get<{ Params: { '*': string } }>('/*', { config: { access: 'public' } }, (request, reply) =>
    isAppRoute(pathOnly(request.url)) ? reply.callNotFound() : reply.sendFile(request.params['*']),
  );
}
