// ESLint flat config. Type-aware rules catch unhandled promises and unsafe `any` use.
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['dist/', 'coverage/', 'node_modules/', 'playwright-report/', 'test-results/']),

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

  // public/theme-init.js runs in the browser as a plain script, before the app (SPEC-platform §8.4).
  {
    files: ['public/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { window: 'readonly', document: 'readonly', navigator: 'readonly' },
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
      ],
    },
  },
);
