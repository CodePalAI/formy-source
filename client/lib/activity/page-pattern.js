/**
 * The page heartbeat's payload: which page a signed-in tab is on, as a route
 * *pattern* — `/forms/[slug]/edit`, never `/forms/my-form/edit`.
 *
 * Read off the matched route record rather than the address bar, so no slug,
 * token, query or fragment can ever reach the server. The API refuses anything
 * outside the same character set (`PageActivityController`).
 */

const PATTERN = /^\/[A-Za-z0-9._~\-/[\]]*$/
const ROUTE_NAME = /^[A-Za-z0-9._-]+$/
const MAX_PATH = 255
const MAX_ROUTE = 120

/**
 * `/forms/:slug()/edit` → `/forms/[slug]/edit`, `/:all(.*)*` → `/[...all]`.
 *
 * @param {{ matched?: Array<{ path?: string }> }|null|undefined} route
 * @returns {string|null} null when the route has no usable pattern.
 */
export function pagePattern(route) {
  const matched = Array.isArray(route?.matched) ? route.matched : []
  const raw = matched.length ? matched[matched.length - 1]?.path : null
  if (typeof raw !== 'string' || !raw.startsWith('/')) return null

  let pattern = raw.replace(
    /:([A-Za-z_][A-Za-z0-9_]*)(\([^/]*?\))?([?*+])?/g,
    (_, name, expression, modifier) => (modifier === '*' || modifier === '+' || expression?.includes('.*')
      ? `[...${name}]`
      : `[${name}]`),
  )
  if (pattern.length > 1) pattern = pattern.replace(/\/+$/, '') || '/'

  return pattern.length <= MAX_PATH && PATTERN.test(pattern) ? pattern : null
}

/**
 * @param {{ name?: unknown, matched?: Array<{ path?: string }> }|null|undefined} route
 * @param {string} tab A random id for this browser tab, held in memory only.
 * @returns {{ path: string, route: string|null, tab: string }|null}
 */
export function pageActivityPayload(route, tab) {
  const path = pagePattern(route)
  if (!path) return null

  const name = typeof route?.name === 'string' ? route.name : null

  return {
    path,
    route: name && name.length <= MAX_ROUTE && ROUTE_NAME.test(name) ? name : null,
    tab,
  }
}

/** A fresh id for this tab. Not stored anywhere: a reload is a new tab. */
export function newTabId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}
