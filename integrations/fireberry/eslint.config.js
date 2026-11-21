import js from '@eslint/js'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'build', 'node_modules', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, __COMPONENT__: 'readonly' } },
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // Hebrew/RTL: physical directions break mirroring. Logical properties only.
      'no-restricted-syntax': ['error', {
        selector: 'Literal[value=/\\b(margin|padding)-(left|right)\\b|\\b(left|right):/]',
        message: 'Use logical properties (inline-start/end) so RTL mirrors correctly.',
      }],
    },
  },
  {
    files: ['scripts/**/*.mjs', '*.config.{js,ts}', 'dev/**/*.{js,ts,mjs}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-restricted-syntax': 'off' },
  },
)
