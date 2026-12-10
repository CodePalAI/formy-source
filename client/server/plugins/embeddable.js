import { getDomain } from '../utils/domain.js'
import { isMcpPage } from '~/lib/mcp/privacy.js'
import { CASHCOW_APP_ROUTE_RE, CASHCOW_CONNECT_ROUTE_RE, cashcowFrameAncestors } from '~/lib/cashcow/framing.js'
import { FIREBERRY_CONNECT_ROUTE_RE, FILL_LINK_ROUTE_RE } from '~/lib/fireberry/routes.js'

// Matches the public form runner `/forms/<slug>` (optionally with a trailing
// slash, query string, or hash) but NOT nested owner-only routes such as
// `/forms/<slug>/edit`, `/forms/<slug>/show/...`, or `/forms/create/...`.
export const PUBLIC_FORM_ROUTE_RE = /^\/forms\/(?!create(?:\/|\?|#|$))[^/?#]+\/?(?:[?#]|$)/

// Directives every page can carry whatever its framing: no plugin content
// (<object>/<embed>) and no <base> that re-points the page's relative URLs.
// Formy renders neither, so they only close injection gadgets.
export const BASELINE_CSP = "object-src 'none'; base-uri 'self'"

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook("render:response", (response, { event }) => {
    const routePath = event.node?.req?.url || event.node?.req?.originalUrl
    // The Fireberry approval popup and a personal fill link: never framed
    // (an approval screen; a customer's own answers), never cached, never
    // leaking their address in a Referer.
    if (routePath && (FIREBERRY_CONNECT_ROUTE_RE.test(routePath) || FILL_LINK_ROUTE_RE.test(routePath))) {
      delete response.headers['content-security-policy']
      delete response.headers['x-frame-options']
      response.headers['Content-Security-Policy'] = "frame-ancestors 'none'"
      response.headers['X-Frame-Options'] = 'DENY'
      response.headers['Referrer-Policy'] = 'no-referrer'
      response.headers['Cache-Control'] = 'private, no-store'
      delete response.headers['x-powered-by']
      return
    }
    if (routePath && CASHCOW_CONNECT_ROUTE_RE.test(routePath)) {
      delete response.headers['content-security-policy']
      delete response.headers['x-frame-options']
      response.headers['Content-Security-Policy'] = "frame-ancestors 'none'"
      response.headers['X-Frame-Options'] = 'DENY'
      response.headers['Referrer-Policy'] = 'no-referrer'
      delete response.headers['x-powered-by']
      return
    }
    if (routePath && CASHCOW_APP_ROUTE_RE.test(routePath)) {
      const runtime = useRuntimeConfig()
      delete response.headers['content-security-policy']
      delete response.headers['x-frame-options']
      delete response.headers['X-Frame-Options']
      response.headers['Content-Security-Policy'] = `frame-ancestors ${cashcowFrameAncestors(runtime.cashcowFrameAncestors, runtime.public?.env)};`
      // The URL carries CashCow's signed_request until the page strips it.
      response.headers['Referrer-Policy'] = 'no-referrer'
      response.headers['Cache-Control'] = 'no-store'
      delete response.headers['x-powered-by']
      return
    }
    if (isMcpPage(routePath)) {
      delete response.headers['content-security-policy']
      delete response.headers['x-frame-options']
      response.headers['Content-Security-Policy'] = "frame-ancestors 'none'"
      response.headers['X-Frame-Options'] = 'DENY'
      delete response.headers['x-powered-by']
      return
    }
    const config = useRuntimeConfig()
    
    // Parse allowed domains from private config
    const allowedDomains = config.allowedEmbedDomains
      ? config.allowedEmbedDomains.split(',').map(domain => domain.trim()).filter(Boolean)
      : []

    // Normalize allowed domains to hostnames (supports plain host or full URL)
    const normalizedAllowed = allowedDomains.map((d) => (getDomain(d) || '').toLowerCase()).filter(Boolean)
    
    // Remove legacy header to control framing via CSP
    delete response.headers["X-Frame-Options"]
    delete response.headers["x-frame-options"]

    // Only the public form runner (`/forms/<slug>`) is embeddable. A bare
    // `startsWith('/forms/')` also matches owner-only dashboard routes
    // (`/forms/<slug>/edit`, `/forms/<slug>/show/*`, `/forms/create/*`),
    // which would then be served with no framing protection at all and be
    // trivially clickjackable in the owner's authenticated session.
    const isPublicFormRoute = !!routePath && PUBLIC_FORM_ROUTE_RE.test(routePath)

    if (!isPublicFormRoute) {
      const ancestors = ["'self'"]

      // Dev hosts must not be advertised as valid framing ancestors in
      // production. CSP frame-ancestors doesn't support port wildcards, so
      // local development lists the common dev ports explicitly.
      if ((config.public?.env || 'local') !== 'production') {
        const commonPorts = ['', ':3000', ':3001', ':4200', ':5000', ':5173', ':8000', ':8080', ':8081', ':9000']
        commonPorts.forEach(port => {
          ancestors.push(`http://localhost${port}`)
          ancestors.push(`https://localhost${port}`)
          ancestors.push(`http://127.0.0.1${port}`)
          ancestors.push(`https://127.0.0.1${port}`)
        })
      }

      const referer = event.node?.req?.headers?.referer || ''
      const refererHost = referer ? (getDomain(referer) || '').toLowerCase() : ''

      function hostMatchesAllowed(host, allowedHost) {
        if (!host || !allowedHost) return false
        return host === allowedHost || host.endsWith(`.${allowedHost}`)
      }

      const matched = normalizedAllowed.find((allowedHost) => hostMatchesAllowed(refererHost, allowedHost))
      if (matched) {
        ancestors.push(`https://${refererHost}`)
      }

      // Restrict embedding to self + (optionally) matched allowlisted domain
      response.headers["Content-Security-Policy"] = `frame-ancestors ${ancestors.join(' ')}; ${BASELINE_CSP}`
      // For scanners and old browsers that read only the legacy header. Left
      // out when another origin may frame the page, which it cannot express.
      if (ancestors.length === 1) {
        response.headers["X-Frame-Options"] = 'SAMEORIGIN'
      }
    } else {
      // Public forms: embeddable anywhere, so no frame-ancestors
      response.headers["Content-Security-Policy"] = BASELINE_CSP
    }

    // Enable required features within the embedded document
    response.headers["Permissions-Policy"] = [
      "clipboard-read=(self)",
      "clipboard-write=(self)",
      "identity-credentials-get=(self)",
      "fullscreen=(self)"
    ].join(", ")

    delete response.headers["x-powered-by"]

  })
})
