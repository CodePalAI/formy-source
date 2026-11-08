import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'

/**
 * The production Sentry DSN is baked into runtimeConfig as a fallback. It used to
 * apply in every environment, so local dev and local production-mode previews
 * raised issues in the production project and skewed its p95 (local traces on
 * `GET /templates/**` measured 7.05s against a real 1.94s).
 *
 * Both directions of this gate are dangerous: losing it re-pollutes production,
 * and over-tightening it silently blinds production error reporting.
 */
async function resolveDsn(env: Record<string, string | undefined>) {
  vi.resetModules()
  const previous = { ...process.env }
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    const config = (await import('../../runtimeConfig.js')).default
    return config.public.SENTRY_DSN_PUBLIC
  } finally {
    process.env = previous
  }
}

describe('Sentry DSN is gated by environment', () => {
  beforeEach(() => vi.resetModules())
  afterEach(() => vi.resetModules())

  it('reports to the production project in production', async () => {
    const dsn = await resolveDsn({ NUXT_PUBLIC_ENV: 'production', SENTRY_DSN_PUBLIC: undefined })
    expect(dsn).toContain('ingest.us.sentry.io')
  })

  it.each(['local', 'dev', 'e2e', 'codex', undefined])('stays disabled when env is %s', async (env) => {
    const dsn = await resolveDsn({ NUXT_PUBLIC_ENV: env, SENTRY_DSN_PUBLIC: undefined })
    expect(dsn).toBeNull()
  })

  it('still honours an explicitly provided DSN off production', async () => {
    const dsn = await resolveDsn({ NUXT_PUBLIC_ENV: 'dev', SENTRY_DSN_PUBLIC: 'https://explicit@example.test/1' })
    expect(dsn).toBe('https://explicit@example.test/1')
  })
})
