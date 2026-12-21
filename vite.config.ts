import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { precompress } from './scripts/precompress.ts';
import { countRules, builtModules, fillWebsiteHtml } from './src/client/website/build-facts.ts';
import { stopsBeingBuilt } from './src/client/website/modules.ts';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

// The website's facts come from the project's own documents (SPEC-website §5).
const ruleCount = countRules(readFileSync('security_Rules.md', 'utf8'));
const beingBuilt = stopsBeingBuilt(builtModules(readFileSync('app.md', 'utf8')));

/** The fonts the website's first screen uses, preloaded so the text doesn't swap late (§7). */
const firstScreenFonts = /\/(manrope|readex-pro)-latin-wght-normal-[\w-]+\.woff2$/;

/**
 * The website (SPEC-website §10.1): a second page with no React. In development `/` serves it, as
 * the server does in production. Its build facts are filled into the HTML, and its fonts preloaded.
 */
function website(): Plugin {
  const isWebsite = (path: string) => path.endsWith('website.html');
  return {
    name: 'erp-website',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url?.startsWith('/?'))
          req.url = `/website.html${req.url.slice(1)}`;
        next();
      });
    },
    transformIndexHtml: {
      order: 'pre',
      handler: (html, ctx) =>
        isWebsite(ctx.filename) ? fillWebsiteHtml(html, { ruleCount, beingBuilt }) : html,
    },
  };
}

function websiteFontPreload(): Plugin {
  return {
    name: 'erp-website-font-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!ctx.bundle || !ctx.filename.endsWith('website.html')) return;
        return Object.values(ctx.bundle)
          .filter((file) => file.type === 'asset' && firstScreenFonts.test(`/${file.fileName}`))
          .map((file) => ({
            tag: 'link',
            attrs: {
              rel: 'preload',
              href: `/${file.fileName}`,
              as: 'font',
              type: 'font/woff2',
              crossorigin: true,
            },
            injectTo: 'head' as const,
          }));
      },
    },
  };
}

/** Writes .br and .gz copies of the built text files, which the server sends (SPEC-website §7). */
function compressedCopies(): Plugin {
  let outDir = '';
  return {
    name: 'erp-compressed-copies',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    // After every file is written, the public folder's included. A build that failed before
    // writing anything keeps its own error.
    closeBundle() {
      if (existsSync(outDir)) precompress(outDir);
    },
  };
}

export default defineConfig({
  root: 'src/client',
  publicDir: '../../public',
  // Only variables starting with PUBLIC_ are built into the browser bundle (SEC-1).
  envPrefix: 'PUBLIC_',
  // Public build facts only, never secrets (SEC-1).
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __WEBSITE_RULE_COUNT__: JSON.stringify(ruleCount),
  },
  plugins: [react(), tailwindcss(), website(), websiteFontPreload(), compressedCopies()],
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
    sourcemap: false, // SEC-3: no source maps in production
    // Never inline assets as data: URLs. Small font subsets would otherwise be inlined, and the CSP
    // only allows fonts from the app's own origin (font-src 'self').
    assetsInlineLimit: 0,
    // The website's 3D world is one lazy chunk of about 570 kB (145 kB compressed);
    // scripts/website-budget.ts holds it to its compressed budget (SPEC-website §7).
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      input: {
        index: resolve('src/client/index.html'),
        website: resolve('src/client/website.html'),
        // The legal pages (SPEC-privacy §8.1): plain pages like the website, served by the server
        // with the contact address filled in (src/server/http/legal.ts).
        'legal/privacy': resolve('src/client/legal/privacy.html'),
        'legal/imprint': resolve('src/client/legal/imprint.html'),
        'legal/terms': resolve('src/client/legal/terms.html'),
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
