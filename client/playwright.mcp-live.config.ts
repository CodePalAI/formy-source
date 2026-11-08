import { defineConfig } from '@playwright/test'
import { resolve } from 'node:path'

if (process.env.FORMY_MCP_LIVE_E2E !== '1' || !process.env.MCP_LIVE_OUTPUT || !process.env.MCP_LIVE_PRIVATE) {
  throw new Error('Use the guarded scripts/test-mcp-live.sh runner.')
}

const browserEnvironment = { ...process.env }
delete browserEnvironment.MCP_LIVE_PRIVATE

export default defineConfig({
  testDir: './test/e2e',
  testMatch: 'mcp-live-connections.spec.ts',
  outputDir: resolve(process.env.MCP_LIVE_OUTPUT),
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  timeout: 90000,
  expect: { timeout: 15000 },
  reporter: [['./test/e2e/helpers/mcp-live-reporter.ts']],
  use: {
    headless: true,
    ignoreHTTPSErrors: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    actionTimeout: 15000,
    navigationTimeout: 30000,
    contextOptions: { reducedMotion: 'reduce' },
    launchOptions: {
      env: browserEnvironment,
      firefoxUserPrefs: {
        'browser.cache.disk.enable': false,
        'browser.cache.offline.enable': false,
        'browser.sessionstore.resume_from_crash': false,
        'browser.sessionstore.max_tabs_undo': 0,
        'browser.privatebrowsing.autostart': true,
        'browser.formfill.enable': false,
        'signon.rememberSignons': false,
      },
    },
  },
  projects: [{ name: 'firefox-mcp-live', use: { browserName: 'firefox' } }],
})
