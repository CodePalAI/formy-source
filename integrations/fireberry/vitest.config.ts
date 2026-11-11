import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const here = import.meta.dirname

export default defineConfig({
  plugins: [react()],
  define: {
    __COMPONENT__: JSON.stringify('side'),
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    setupFiles: [resolve(here, 'tests/setup.ts')],
    css: false,
    restoreMocks: true,
    // The SDK's ES build imports directories, which Node cannot resolve: let Vite bundle it.
    server: { deps: { inline: ['@fireberry/sdk'] } },
    env: { VITE_FORMY_API_BASE: 'https://formy.test/api', VITE_FORMY_APP_URL: 'https://formy.test' },
  },
})
