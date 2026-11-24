import { defineConfig } from 'vitest/config'
import { defineVitestProject } from '@nuxt/test-utils/config'
import { resolve } from 'path'
import { templateCatalogVitePlugin } from './scripts/templates/template-catalog-vite-plugin.mjs'

export default defineConfig({
  resolve: {
    alias: {
      '~': resolve(__dirname, '.'),
      '~/': resolve(__dirname, './'),
    },
  },
  test: {
    globals: true,
    globalSetup: ['test/setup-sitemap-lastmod.mjs'],
    projects: [
      {
        // Project-level resolve: Vitest 3 does not inherit the root `resolve`
        // into projects, so without this a unit test cannot import any module
        // that uses the `~` alias — which is most of `lib/`.
        resolve: {
          alias: {
            '~': resolve(__dirname, '.'),
            '~/': resolve(__dirname, './'),
          },
        },
        plugins: [templateCatalogVitePlugin()],
        test: {
          name: 'unit',
          include: ['test/unit/**/*.{test,spec}.ts'],
          environment: 'node',
          testTimeout: 5000,
          setupFiles: ['test/setup-storage.ts'],
          // Run through Vite so a test can mock the modules Nitro's runtime
          // imports (test/unit/incomplete-render.test.ts).
          server: {deps: {inline: [/[\\/]nitropack[\\/]/]}},
        },
      },
      await defineVitestProject({
        test: {
          name: 'nuxt',
          include: ['test/nuxt/**/*.{test,spec}.ts'],
          environment: 'nuxt',
          testTimeout: 20000,
          setupFiles: ['test/setup-storage.ts', 'test/nuxt/setup.ts'],
          environmentOptions: {
            nuxt: {
              domEnvironment: 'jsdom',
            },
          },
        },
      }),
    ],
  },
})
