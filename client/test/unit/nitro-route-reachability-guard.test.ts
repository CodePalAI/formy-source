import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const clientRoot = resolve(__dirname, '../..')

function walk(dir: string): string[] {
  let out: string[] = []

  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    out = statSync(full).isDirectory()
      ? out.concat(walk(full))
      : out.concat(relative(clientRoot, full))
  }

  return out
}

const BROWSER_SOURCE_DIRS = ['pages', 'components', 'composables', 'middleware', 'lib', 'plugins']

/**
 * The ALB, not Nuxt, decides who answers a URL in production.
 *
 * `infra/terraform/alb.tf` forwards `/api/*` (plus `/open/*`, `/storage/*` and
 * friends) to the Laravel target group; the Nuxt service is only the listener's
 * *default* action. So a Nitro route under `server/api/` is reachable from the
 * browser in dev, where Nuxt serves everything, and answered by Laravel — a 404
 * with a Hebrew "המשאב המבוקש לא נמצא" — in production.
 *
 * That is precisely how the checkout's own endpoints shipped broken: every
 * local test passed, the page rendered, and the 404 surfaced only as the
 * generic "not authorised" gate, because a failed lookup and a refusal looked
 * the same from the outside.
 *
 * SSR-only callers are unaffected (an internal `$fetch` never leaves the
 * process, which is why `server/api/feature-flags` still works), so the rule
 * enforced here is narrow: nothing the *browser* fetches may sit under `/api/`.
 *
 * `plugins/feature-flags.client.js` carries a comment describing this same trap,
 * which is where the rule came from — so comments are stripped before matching,
 * or the documentation of the hazard would itself trip the guard.
 */

/** Strips block and line comments so prose about `/api/` is not a violation. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}
describe('browser-called Nitro routes', () => {
  const offenders = BROWSER_SOURCE_DIRS
    .flatMap((dir) => walk(resolve(clientRoot, dir)))
    .filter((file) => /\.(vue|js|ts)$/.test(file))
    // `*.server.*` runs only during SSR, where the call never reaches the ALB.
    .filter((file) => !/\.server\.(js|ts)$/.test(file))
    .filter((file) => /['"`]\/api\//.test(stripComments(readFileSync(resolve(clientRoot, file), 'utf8'))))

  it('never fetch a path the ALB routes to Laravel', () => {
    expect(
      offenders,
      'These files fetch a "/api/..." path from the browser. In production the ALB '
      + 'sends /api/* to Laravel, so Nitro never sees it. Serve the route from '
      + 'server/routes/ under a path the client target group receives.',
    ).toEqual([])
  })
})
