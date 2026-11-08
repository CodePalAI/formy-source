import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { snakeCase } from 'scule'

/**
 * Cross-boundary contract: the ECS task environment (Terraform) must line up
 * with the runtime config keys (Nuxt).
 *
 * Why this test exists: `runtimeConfig.js` resolves the production Sentry DSN at
 * BUILD time behind a `NUXT_PUBLIC_ENV === 'production'` gate that the Docker
 * build does not satisfy, so the image ships `SENTRY_DSN_PUBLIC: ''`. The only
 * thing that makes browser + SSR Sentry work in production is the runtime env
 * override in `infra/terraform/service_client.tf`. `Sentry.init({ dsn: '' })` is
 * a silent no-op, so if either side is renamed nothing breaks loudly — the
 * frontend just stops reporting, exactly as it did before this was fixed.
 *
 * Nitro resolves an env var name as `NUXT_ + snakeCase(path).toUpperCase()`
 * (nitropack `applyEnv`/`getEnv`), which is what `envKeyFor` reproduces here.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')

const runtimeConfigSource = readFileSync(resolve(clientRoot, 'runtimeConfig.js'), 'utf8')
const terraformSource = readFileSync(
  resolve(repoRoot, 'infra/terraform/service_client.tf'),
  'utf8',
)

/** Mirrors nitropack's `getEnv()` for a `public.<key>` runtime config path. */
function envKeyFor(publicKey: string): string {
  return `NUXT_${snakeCase(`public_${publicKey}`).toUpperCase()}`
}

const SENTRY_PUBLIC_KEYS = [
  'SENTRY_DSN_PUBLIC',
  'SENTRY_TRACES_SAMPLE_RATE',
  'SENTRY_REPLAY_SAMPLE_RATE',
  'SENTRY_ERROR_REPLAY_SAMPLE_RATE',
] as const

describe('sentry runtime config contract', () => {
  it('derives the documented env var names from the runtime config keys', () => {
    // Guards the assumption the whole fix rests on: an already-SCREAMING_SNAKE
    // runtime config key round-trips to itself rather than being mangled.
    expect(envKeyFor('SENTRY_DSN_PUBLIC')).toBe('NUXT_PUBLIC_SENTRY_DSN_PUBLIC')
    expect(envKeyFor('posthogKey')).toBe('NUXT_PUBLIC_POSTHOG_KEY')
  })

  it.each(SENTRY_PUBLIC_KEYS)(
    'exposes public.%s in runtimeConfig so Nitro can override it',
    (key) => {
      // applyEnv only walks keys that already exist in the build-time snapshot;
      // an env var for a missing key is silently ignored.
      expect(runtimeConfigSource).toMatch(new RegExp(`^\\s*${key}:`, 'm'))
    },
  )

  it.each(SENTRY_PUBLIC_KEYS)(
    'injects the matching env var for public.%s in the client task definition',
    (key) => {
      expect(terraformSource).toContain(`name = "${envKeyFor(key)}"`)
    },
  )

  it('sources the browser DSN from a variable rather than hardcoding it', () => {
    expect(terraformSource).toMatch(
      /name = "NUXT_PUBLIC_SENTRY_DSN_PUBLIC", value = var\.sentry_client_dsn/,
    )
  })

  it('merges the Sentry env block into the client task environment', () => {
    // A dangling local would still `terraform validate` but never reach ECS.
    expect(terraformSource).toMatch(/client_environment\s*=\s*concat\(\[/)

    // Assert the local is an argument of *that* concat, wherever it sits in the
    // list. Matching the literal `local.client_sentry_environment)` instead
    // silently required it to be the final argument, so merging any second
    // block (e.g. the checkout env) broke a guard that had nothing to say
    // about it.
    const concatCall = terraformSource.slice(terraformSource.indexOf('client_environment'))
    const merged = concatCall.slice(0, concatCall.indexOf('\n}'))
    expect(merged).toContain('local.client_sentry_environment')
  })
})
