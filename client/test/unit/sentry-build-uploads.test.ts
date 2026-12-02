import { afterEach, describe, expect, it, vi } from 'vitest'

async function productionConfig(token?: string) {
  vi.resetModules()
  vi.stubGlobal('defineNuxtConfig', <T>(config: T) => config)
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('VITEST', undefined)
  vi.stubEnv('NUXT_PUBLIC_APP_URL', 'https://example.test')
  vi.stubEnv('SENTRY_AUTH_TOKEN', token)
  return (await import('../../nuxt.config')).default
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.resetModules()
})

describe('Sentry build uploads', () => {
  // sentry-cli injects the debug ids and uploads the maps after Vite, outside
  // the build's heap (scripts/sentry-sourcemaps.mjs, sentry-sourcemaps.test.ts).
  it.each([undefined, '', ' \n\t', 'test-build-token'])('keeps Sentry instrumented with no build plugin in the bundle (%j)', async (token) => {
    const config = await productionConfig(token)
    expect(config.sentry.sourceMapsUploadOptions).toEqual({ enabled: false, telemetry: false })
    expect(config.modules).toContain('@sentry/nuxt/module')
    expect(config.sentry.autoInjectServerSentry).toBe('top-level-import')
    expect(config.sourcemap).toEqual({ client: 'hidden', server: true })
  })
})
