import { authoringPath } from '../audit/routes.js'
import { decodeJwtPayload } from '../auth/jwt.js'

const STATIC_PATHS = new Set([
  '/', '/home', '/welcome', '/pricing', '/login', '/register', '/about', '/contact',
  '/privacy-policy', '/terms', '/terms-conditions', '/refund-policy', '/accessibility-statement',
  '/security-policy', '/editorial-policy', '/authors/tomer-gal', '/sitemap', '/hebrew-form-builder',
  '/subscriptions/success', '/subscriptions/error', '/subscription/success', '/subscription/error',
  '/settings', '/settings/profile', '/settings/account', '/settings/password',
  '/settings/security', '/settings/notifications', '/settings/billing',
  '/settings/subscription', '/settings/subscriptions', '/settings/connections',
  '/settings/integrations', '/settings/api-tokens', '/settings/preferences',
  '/settings/workspace', '/settings/workspaces', '/settings/privacy',
])
const PUBLIC_PATH = /^\/(?:blog|templates|tools|features|solutions|compare|integrations)(?:\/[a-z0-9][a-z0-9_-]{0,63}){0,2}$/
// The help center, workflow guides, developer docs, changelog and video watch
// pages: a hub and one level of slugs (a month for the changelog). Visits are
// recorded; DOM replay stays with PUBLIC_PATH (replayPageAllowed). The API
// mirrors both in JourneyRoutePolicy, and test/fixtures/journey-site-routes.json
// holds them to the same list.
const GUIDE_PATH = /^\/(?:help|guides|developers|changelog|videos)(?:\/[a-z0-9][a-z0-9_-]{0,63})?$/

export function journeyActor({ user, token, impersonating, local = false }) {
  const claims = decodeJwtPayload(token)
  if (local || impersonating || claims?.impersonating || claims?.admin_impersonating
    || user?.admin || user?.moderator || user?.template_editor || user?.is_blocked) return 'excluded'
  if (!token && !user) return 'guest'
  if (!token || !user?.id || String(claims?.sub) !== String(user.id)) return 'unknown'
  return String(user.id)
}

export function journeyPage(route, formContext = null) {
  const path = String(route?.path || '').replace(/([^/])\/$/, '$1')
  const name = String(route?.name || '')
  // Every page Nuxt resolves has a name. A route without one is the router's
  // start location — the address it reports before the first navigation
  // resolves, "/" whatever the browser shows — or no page at all. The API
  // refuses a visit without a route, so sending it only buys a 422.
  if (!name) return null
  const canonical = authoringPath(path, name)
  if (canonical) {
    if (canonical.includes('[form]') && !formContext) return null
    return { path: canonical, route: name, ...(formContext ? { form_context: formContext } : {}) }
  }
  if (name === 'forms-slug' && formContext) {
    return { path: '/forms/[form]', route: name, form_context: formContext }
  }
  if (name === 'signing-token' && formContext) {
    return { path: '/signing/[redacted]', route: name, form_context: formContext }
  }
  if (!STATIC_PATHS.has(path) && !PUBLIC_PATH.test(path) && !GUIDE_PATH.test(path)) return null
  return { path, route: name }
}

/** Only low-churn marketing surfaces can start a DOM recorder. */
export function replayPageAllowed(path) {
  return path === '/' || path === '/pricing' || PUBLIC_PATH.test(path)
}

export function clickAction(target) {
  // No selector, label, data attribute, input value or editable content travels.
  const element = target?.closest?.('button, a, input, select, textarea, [contenteditable]')
  if (!element || element.closest('[contenteditable], [data-journey-private]')) return null
  if (element.tagName === 'BUTTON') return 'button'
  if (element.tagName === 'A') return 'link'
  return 'control'
}

export function journeyReferrer(value) {
  if (!value) return null
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    if (!['http:', 'https:'].includes(url.protocol) || host.length > 253
      || /^\d+\.\d+\.\d+\.\d+$/.test(host)
      || !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null
    return host
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    return null
  }
}
