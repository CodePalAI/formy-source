import { describe, expect, it, vi } from 'vitest'
import { normalizeDsn, resolveRuntimeDsn } from '../../lib/sentry/dsn'

/**
 * Regression cover for the failure that blinded the entire production frontend.
 *
 * `client/runtimeConfig.js` resolves the browser DSN at BUILD time behind a
 * `NUXT_PUBLIC_ENV === 'production'` gate, but the prod image never sets
 * NUXT_PUBLIC_ENV, so it baked an empty DSN. The ECS task's
 * `NUXT_PUBLIC_ENV=production` fixed `public.env` but could not re-run the
 * build-time resolver, and the live site shipped `SENTRY_DSN_PUBLIC:""`
 * alongside `env:"production"`.
 *
 * `Sentry.init({ dsn: '' })` is a silent no-op — no throw, no warning — so the
 * only symptom was an absence of events, which is indistinguishable from a
 * healthy release. The DSN is now injected at runtime
 * (NUXT_PUBLIC_SENTRY_DSN_PUBLIC, see infra/terraform/service_client.tf) and
 * this resolver makes the misconfiguration loud instead of silent.
 */
describe('normalizeDsn', () => {
  it.each([
    ['empty string', ''],
    ['whitespace only', '   '],
    ['null', null],
    ['undefined', undefined],
    ['non-string', 42],
  ])('treats %s as no DSN', (_label, value) => {
    expect(normalizeDsn(value)).toBeUndefined()
  })

  it('passes a real DSN through, trimmed', () => {
    expect(normalizeDsn('  https://key@o1.ingest.us.sentry.io/2  '))
      .toBe('https://key@o1.ingest.us.sentry.io/2')
  })
})

describe('resolveRuntimeDsn', () => {
  const logger = () => ({ error: vi.fn() })

  it('returns the DSN when one is configured', () => {
    const log = logger()
    expect(resolveRuntimeDsn('https://key@o1.ingest.us.sentry.io/2', 'production', { logger: log }))
      .toBe('https://key@o1.ingest.us.sentry.io/2')
    expect(log.error).not.toHaveBeenCalled()
  })

  it('shouts when production has no DSN', () => {
    const log = logger()

    expect(resolveRuntimeDsn('', 'production', { logger: log })).toBeUndefined()

    expect(log.error).toHaveBeenCalledOnce()
    // The message has to name the fix, because the person reading it is
    // looking at an empty Sentry project with no other clue.
    expect(log.error.mock.calls[0][0]).toContain('NUXT_PUBLIC_SENTRY_DSN_PUBLIC')
  })

  it.each(['local', 'dev', 'e2e', 'codex', 'test', undefined, ''])(
    'stays quiet when env is %s',
    (env) => {
      const log = logger()
      expect(resolveRuntimeDsn(null, env, { logger: log })).toBeUndefined()
      expect(log.error).not.toHaveBeenCalled()
    },
  )

  it('shouts for any other non-local environment, not just "production"', () => {
    // A future "staging" task with a missing DSN must not be silently dark.
    const log = logger()
    expect(resolveRuntimeDsn(undefined, 'staging', { logger: log })).toBeUndefined()
    expect(log.error).toHaveBeenCalledOnce()
  })
})
