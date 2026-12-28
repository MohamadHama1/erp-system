import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, normalizePath, type Plugin } from 'vite';
import { precompress } from './scripts/precompress.ts';
import { languages } from './src/client/lib/preferences.ts';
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

/** `import … from 'zod'` gets src/client/zod.ts, which keeps Zod from trying eval (CSP). */
function zodWithoutEval(): Plugin {
  const ours = normalizePath(resolve('src/client/zod.ts'));
  return {
    name: 'erp-zod-without-eval',
    enforce: 'pre',
    resolveId: (source, importer) => (source === 'zod' && importer !== ours ? ours : null),
  };
}

/**
 * Writes the file of each language's texts on the tag of public/early.js, which starts loading the
 * right one before the app's code is there (SPEC-platform §8.7).
 */
function earlyTexts(): Plugin {
  return {
    name: 'erp-early-texts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle || !ctx.filename.endsWith('/index.html')) return;
        const files = Object.values(ctx.bundle).flatMap((file) => {
          const texts = file.type === 'chunk' ? file.facadeModuleId : null;
          const language = /\/src\/client\/i18n\/(\w+)\.json$/.exec(texts ?? '')?.[1];
          return language ? [`data-${language}="/${file.fileName}"`] : [];
        });
        const tag = '<script src="/early.js"';
        if (files.length !== languages.length || !html.includes(tag)) {
          throw new Error(`Expected the texts of ${languages.length} languages in index.html.`);
        }
        return html.replace(tag, `${tag} ${files.sort().join(' ')}`);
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

/** The pages the app isn't part of: the website and the legal pages. */
const otherPages = ['website.html', 'legal/privacy.html', 'legal/imprint.html', 'legal/terms.html'];

interface ModuleGraph {
  getModuleInfo: (id: string) => { importedIds: string[]; dynamicallyImportedIds: string[] } | null;
}

/** A module and everything it imports. `later` counts what it loads later with import() too. */
function withImports(
  graph: ModuleGraph,
  id: string,
  { later = false } = {},
  seen = new Set<string>(),
): Set<string> {
  if (seen.has(id)) return seen;
  seen.add(id);
  const { importedIds = [], dynamicallyImportedIds = [] } = graph.getModuleInfo(id) ?? {};
  for (const imported of later ? [...importedIds, ...dynamicallyImportedIds] : importedIds) {
    withImports(graph, imported, { later }, seen);
  }
  return seen;
}

/**
 * Which file a module of the app goes into (SPEC-platform §8.7). What the app needs to start is one
 * file: on a slow network, every further one waits for its turn. The few modules that the website
 * needs too, at once or later, are in a file of their own: or it would load the app, and start it.
 */
function appFiles() {
  const page = (name: string) => normalizePath(resolve('src/client', name));
  let first: Set<string> | undefined;
  let elsewhere: Set<string> | undefined;
  const isFirst = (id: string, graph: ModuleGraph) =>
    (first ??= withImports(graph, page('index.html'))).has(id);
  const isElsewhere = (id: string, graph: ModuleGraph) =>
    (elsewhere ??= new Set(
      otherPages.flatMap((name) => [...withImports(graph, page(name), { later: true })]),
    )).has(id);
  return [
    {
      // Taken first, or the app's file would take them along with the modules that import them.
      priority: 1,
      name: (id: string, graph: ModuleGraph) =>
        isFirst(id, graph) && isElsewhere(id, graph) ? 'common' : null,
    },
    { name: (id: string, graph: ModuleGraph) => (isFirst(id, graph) ? 'app' : null) },
  ];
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
  plugins: [
    react(),
    tailwindcss(),
    zodWithoutEval(),
    website(),
    websiteFontPreload(),
    earlyTexts(),
    compressedCopies(),
  ],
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
      output: { codeSplitting: { groups: appFiles() } },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
