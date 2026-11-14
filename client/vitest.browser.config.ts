import { defineConfig } from 'vitest/config'
import { resolve } from 'path'

/**
 * The tests that cannot be answered without a rendering engine.
 *
 * PDF pagination was the first: the height of wrapped text is a property of the
 * engine, the font and the column width. A constant-based estimate shipped a
 * customer a 4-page preview that printed as 6 sheets, and no unit test could
 * have seen it. Layout tests followed for the same reason.
 *
 * Tracking consent joined them from the other direction. A component test can
 * assert that no script tag was rendered; it cannot tell a tag that never
 * loaded from one the browser fetched anyway, and what a respondent is promised
 * is that nothing was sent. That is a question about network activity, so it is
 * asked of a browser.
 *
 * These launch Chromium, so they need `npx playwright install chromium` and are
 * kept out of `npm run test`. `npm run test:browser` runs them.
 */
export default defineConfig({
  resolve: {
    alias: {
      '~': resolve(__dirname, '.'),
      '~/': resolve(__dirname, './'),
    },
  },
  test: {
    globals: true,
    name: 'browser',
    include: ['test/browser/**/*.{test,spec}.ts'],
    environment: 'node',
    // One browser launch plus four full render-and-print cycles.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
})
