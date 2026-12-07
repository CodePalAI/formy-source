/**
 * Runtime DSN resolution shared by `sentry.client.config.ts` and
 * `sentry.server.config.ts`.
 *
 * Why this exists: the production frontend silently reported nothing for
 * an entire release cycle. `runtimeConfig.js` resolves the baked-in DSN at
 * BUILD time behind a `NUXT_PUBLIC_ENV === 'production'` gate, but neither
 * `docker/Dockerfile.client` nor `deploy-prod.yml` sets `NUXT_PUBLIC_ENV`, so
 * the image shipped an empty DSN. The ECS task's `NUXT_PUBLIC_ENV=production`
 * corrected `public.env` but could not re-run the build-time resolver, and the
 * live site served `SENTRY_DSN_PUBLIC:""` alongside `env:"production"`.
 *
 * Nothing complained, because `Sentry.init({ dsn: '' })` is a silent no-op.
 * Two behaviours here make that class of failure impossible to miss again:
 *
 *   1. Empty / whitespace DSNs normalise to `undefined`, so the SDK takes its
 *      explicit "disabled" path rather than carrying a falsy string around.
 *   2. A production environment with no DSN logs a loud error. It lands in the
 *      browser console and, for Nitro, in the ECS `client` CloudWatch stream,
 *      where `scripts/check-sentry-wiring.sh` and a human can both see it.
 */

const DISABLED_DSN_ENVIRONMENTS = new Set(['local', 'dev', 'development', 'test', 'e2e', 'codex'])

/**
 * Normalises a runtime-config DSN value. Returns `undefined` for anything that
 * is not a usable DSN string so callers can pass it straight to `Sentry.init`.
 */
export function normalizeDsn(rawDsn) {
  if (typeof rawDsn !== 'string') return undefined

  const trimmed = rawDsn.trim()
  return trimmed === '' ? undefined : trimmed
}

/**
 * Resolves the DSN and reports the misconfiguration described above.
 *
 * @param {unknown} rawDsn  `config.public.SENTRY_DSN_PUBLIC`
 * @param {unknown} env     `config.public.env`
 * @param {{ scope?: string, logger?: Pick<Console, 'error'> }} [options]
 * @returns {string|undefined} A usable DSN, or `undefined` when reporting is off.
 */
export function resolveRuntimeDsn(rawDsn, env, options = {}) {
  const { scope = 'sentry', logger = console } = options
  const dsn = normalizeDsn(rawDsn)

  if (dsn) return dsn

  // Off-production the absence of a DSN is the intended, tested default
  // (see test/unit/sentry-dsn-environment-gate.test.ts) — stay quiet.
  const environment = typeof env === 'string' ? env.trim().toLowerCase() : ''
  if (!environment || DISABLED_DSN_ENVIRONMENTS.has(environment)) return undefined

  logger?.error?.(
    `[${scope}] No DSN resolved while NUXT_PUBLIC_ENV="${environment}". ` +
    'Error reporting, tracing and session replay are ALL disabled for this surface. ' +
    'Set NUXT_PUBLIC_SENTRY_DSN_PUBLIC on the running task (infra/terraform/service_client.tf) — ' +
    'the build-time fallback in runtimeConfig.js cannot apply here.'
  )

  return undefined
}
