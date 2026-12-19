import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', '.npm-cache/', 'public/voice-assets/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  {
    // RAG data layer is plain JS over node:sqlite (untyped rows); typing it with JSDoc is a backlog item.
    files: ['server/rag/*.mjs', 'brain/rag-context.mjs', 'tests/rag*.test.mjs'],
    rules: { '@typescript-eslint/ban-ts-comment': 'off' },
  },
);
