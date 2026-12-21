// The legal pages (SPEC-privacy §8.1): /legal/privacy, /legal/imprint and /legal/terms.
// The build writes them with the placeholder __CONTACT_EMAIL__. At startup the server fills in
// CONTACT_EMAIL once and keeps each page in memory, with a Brotli and a gzip copy like the
// website's files. The built files themselves are never served.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';

export const legalPages = ['privacy', 'imprint', 'terms'] as const;

/** Where the build puts the pages, under dist/client. */
export const legalFolder = 'legal';

const placeholder = '__CONTACT_EMAIL__';

interface FilledPage {
  identity: Buffer;
  br: Buffer;
  gzip: Buffer;
}

const htmlEscapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => htmlEscapes[character] ?? character);
}

/**
 * Puts the address into a page: percent-encoded in the mailto link, so a `?` or `#` can't add
 * headers to it (RFC 6068), and HTML-escaped everywhere (INP-2). CONTACT_EMAIL is checked at
 * startup already (env.ts); this keeps the page safe whatever it holds.
 */
export function fillContactEmail(html: string, address: string): string {
  if (!html.includes(`mailto:${placeholder}`)) {
    throw new Error(`A legal page has no mailto:${placeholder} link`);
  }
  const at = address.lastIndexOf('@');
  const mailto = `${encodeURIComponent(address.slice(0, at))}@${encodeURIComponent(address.slice(at + 1))}`;
  return html
    .replaceAll(`mailto:${placeholder}`, `mailto:${escapeHtml(mailto)}`)
    .replaceAll(placeholder, escapeHtml(address));
}

/**
 * The encoding to send a page in: Brotli, then gzip, then none. A coding with q=0, or a q that
 * isn't a number, is refused (RFC 9110 §12.5.3).
 */
export function chooseEncoding(acceptEncoding: string | undefined): 'br' | 'gzip' | undefined {
  const weights = new Map<string, number>();
  for (const part of (acceptEncoding ?? '').toLowerCase().split(',')) {
    const [coding = '', ...parameters] = part.split(';').map((piece) => piece.trim());
    const quality = parameters.find((parameter) => parameter.startsWith('q='));
    weights.set(coding, quality === undefined ? 1 : Number(quality.slice(2)));
  }
  const accepts = (coding: string) => (weights.get(coding) ?? weights.get('*') ?? 0) > 0;
  if (accepts('br')) return 'br';
  if (accepts('gzip')) return 'gzip';
  return undefined;
}

function fill(html: string, address: string): FilledPage {
  const identity = Buffer.from(fillContactEmail(html, address));
  return {
    identity,
    // The pages hold no secret and nothing from the request, so compressing them can't leak
    // anything (BREACH), as with the website's files.
    br: brotliCompressSync(identity, {
      params: {
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
        [constants.BROTLI_PARAM_SIZE_HINT]: identity.length,
      },
    }),
    gzip: gzipSync(identity, { level: 9 }),
  };
}

/**
 * Registers the three pages. A client folder without a `legal` folder (a test fixture) gets none;
 * a build that has one must hold all three, each with its placeholder, or the server won't start.
 */
export function registerLegalPages(
  app: FastifyInstance,
  clientDir: string,
  contactEmail: string,
): void {
  if (!existsSync(join(clientDir, legalFolder))) return;
  for (const page of legalPages) {
    const filled = fill(
      readFileSync(join(clientDir, legalFolder, `${page}.html`), 'utf8'),
      contactEmail,
    );
    app.get(`/${legalFolder}/${page}`, { config: { access: 'public' } }, (request, reply) => {
      const encoding = chooseEncoding(request.headers['accept-encoding']);
      void reply
        .header('content-type', 'text/html; charset=utf-8')
        .header('cache-control', 'no-cache')
        .header('vary', 'accept-encoding');
      if (encoding !== undefined) void reply.header('content-encoding', encoding);
      return reply.send(encoding === undefined ? filled.identity : filled[encoding]);
    });
  }
}
