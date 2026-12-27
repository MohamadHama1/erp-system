// ESLint flat config. Type-aware rules catch unhandled promises and unsafe `any` use.
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    'dist/',
    'coverage/',
    'node_modules/',
    'playwright-report/',
    'test-results/',
    'scrollcraft/',
  ]),

  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  // Plain JS config files aren't part of the TypeScript project.
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    extends: [tseslint.configs.disableTypeChecked],
  },

  // public/theme-init.js and early.js run in the browser as plain scripts, before the app
  // (SPEC-platform §8.4 and §8.7).
  {
    files: ['public/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        window: 'readonly',
        document: 'readonly',
        navigator: 'readonly',
        location: 'readonly',
        fetch: 'readonly',
      },
    },
  },

  // TEN-1 (SPEC-identity §4): company-owned data only goes through forCompany(), the company scope.
  // Only the database layer, identity (which owns the cross-company tables and the scope), the rate
  // limiter's system table, the security log's writer (it stores every company's events, and only
  // ever inserts and deletes expired ones; Owners read through the scope), the notifications', leave's
  // and calendar's retention (they only delete expired rows, in every company), the nightly search for overdue
  // invoices (T45: it writes through each company's scope), the daily job (T30: the backup
  // reads every table in one snapshot, and retention only deletes rows past their time) and the
  // app's start-up files may reach the raw database client.
  {
    files: ['src/**/*.{ts,tsx,js}'],
    ignores: [
      'src/server/db/**',
      'src/server/modules/identity/**',
      'src/server/security/rate-limit.ts',
      'src/server/security/security-log.ts',
      'src/server/modules/calendar/retention.ts',
      'src/server/modules/notifications/retention.ts',
      'src/server/modules/sales/overdue.ts',
      'src/server/modules/finance/retention.ts',
      'src/server/modules/sales/retention.ts',
      'src/server/modules/staff/retention.ts',
      'src/server/jobs/**',
      'src/server/app.ts',
      'src/server/index.ts',
      '**/*.test.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            ...['mysql2', 'mysql2/promise', 'drizzle-orm/mysql2'].map((name) => ({
              name,
              message: 'Use the company scope from forCompany() instead (TEN-1).',
            })),
            {
              // It builds queries without the scope, which could then be run through it.
              name: 'drizzle-orm/mysql-core',
              importNames: ['QueryBuilder'],
              message: 'Build queries with the company scope from forCompany() instead (TEN-1).',
            },
          ],
          patterns: [
            {
              group: ['**/db/client', '**/db/client.ts'],
              message:
                'Modules get the company scope, never the raw database client (TEN-1, SPEC-identity §4).',
            },
          ],
        },
      ],
    },
  },

  // security_Rules.md GEN-3 and INP-2: no dynamic code execution.
  // INP-3: no SQL built from strings. Drizzle's sql`` template is fine, because it sends ${values} as parameters.
  {
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.object.name='sql'][callee.property.name='raw']",
          message:
            'sql.raw() builds SQL from a string (INP-3). Use the sql`` template or the query builder.',
        },
        {
          selector:
            'CallExpression[callee.property.name=/^(query|execute)$/] > TemplateLiteral[expressions.length>0]',
          message:
            'SQL built with ${} (INP-3). Pass values as ? parameters, or use Drizzle instead.',
        },
        {
          selector:
            "CallExpression[callee.property.name=/^(query|execute)$/] > BinaryExpression[operator='+']",
          message: 'SQL built by string concatenation (INP-3). Pass values as ? parameters.',
        },
        // INP-2 and GEN-3: text reaches the page only through React's escaping (security pass 1).
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'Raw HTML (INP-2). Render text as React children, which React escapes.',
        },
        {
          selector:
            'AssignmentExpression > MemberExpression.left[property.name=/^(innerHTML|outerHTML)$/]',
          message: 'Raw HTML (INP-2). Set textContent, or render with React.',
        },
        {
          selector:
            'CallExpression[callee.property.name=/^(insertAdjacentHTML|createContextualFragment|setHTMLUnsafe|parseHTMLUnsafe)$/]',
          message: 'Raw HTML (INP-2). Build elements with React or the DOM, never from a string.',
        },
        {
          selector:
            "CallExpression[callee.object.name='document'][callee.property.name=/^(write|writeln)$/]",
          message: 'document.write (INP-2). Render with React instead.',
        },
      ],
    },
  },
);
