import jsxA11yX from 'eslint-plugin-jsx-a11y-x';
import tsParser from '@typescript-eslint/parser';

export default [
  {
    ignores: ['build/**', '.docusaurus/**', 'coverage/**', 'static/**', 'a11y-output/**', 'playwright-report/**', 'test-results/**'],
  },
  {
    files: ['src/**/*.{ts,tsx,js,jsx}'],
    ...jsxA11yX.configs.recommended,
    languageOptions: {
      ...jsxA11yX.configs.recommended.languageOptions,
      parser: tsParser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    rules: {
      ...jsxA11yX.configs.recommended.rules,
      // Pinned at error so they keep blocking lint:a11y even if the recommended preset relaxes them.
      'jsx-a11y-x/anchor-is-valid': 'error',
      'jsx-a11y-x/interactive-supports-focus': 'error',
      'jsx-a11y-x/no-noninteractive-tabindex': 'error',
      'jsx-a11y-x/label-has-associated-control': 'error',
      'jsx-a11y-x/heading-has-content': 'error',
    },
  },
  {
    files: ['e2e/**/*.{ts,tsx}', '*.config.{ts,js,mjs}', 'sidebars.js'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
  },
];
