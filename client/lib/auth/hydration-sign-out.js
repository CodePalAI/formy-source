/**
 * A signed-in owner sent to sign in while a page the server had just rendered
 * signed in was still hydrating.
 *
 * The server rendered the page with a valid session, then the browser, reading
 * its own cookies, found no token and the `auth` route middleware redirected to
 * /login (writing `intended_url` on the way). Nothing reached the API, so the
 * API's logs show no 401 and nothing else reports it. It was seen once, in an
 * in-app browser on iOS (WKWebView), on 2026-10-19.
 *
 * The report carries cookie *names* only, in the order the browser lists them
 * with duplicates kept, and for the auth cookies whether each was absent, empty
 * or set. Never a value.
 */
import { NamedDiagnosticError } from '../sentry/namedIssue.js'

export const AUTH_COOKIE_NAMES = Object.freeze(['opnform_token', 'token', 'opnform_admin_token', 'admin_token'])

/**
 * @param {unknown} cookieString `document.cookie`
 * @returns {{ cookie_names: string[], auth_cookies: Record<string, Array<'empty' | 'set'>> }}
 *   `auth_cookies[name]` lists each occurrence of that cookie; empty means absent.
 */
export function describeCookies(cookieString) {
  const names = []
  const auth = Object.fromEntries(AUTH_COOKIE_NAMES.map(name => [name, []]))

  for (const part of String(cookieString ?? '').split(';')) {
    const pair = part.trim()
    if (!pair) continue
    const separator = pair.indexOf('=')
    const name = (separator === -1 ? pair : pair.slice(0, separator)).trim()
    const value = separator === -1 ? '' : pair.slice(separator + 1).trim()
    names.push(name)
    if (Object.prototype.hasOwnProperty.call(auth, name)) auth[name].push(value === '' || value === '""' ? 'empty' : 'set')
  }

  return { cookie_names: names, auth_cookies: auth }
}

/**
 * Whether a redirect to sign in is the anomaly rather than an ordinary signed
 * out visit: the browser is hydrating a page the server rendered, and the
 * server had the signed-in user (the `['user']` query it fetched travels in
 * the payload).
 */
export function isHydrationSignOut({ isHydrating, serverRendered, serverUser }) {
  return Boolean(isHydrating && serverRendered && serverUser)
}

/**
 * Report it to Sentry, if the SDK is running. Best-effort: never throws and
 * never delays the redirect it describes.
 *
 * @param {{ route?: unknown, cookieString?: unknown, embedded?: boolean }} details
 * @returns {Promise<void>}
 */
export async function reportHydrationSignOut({ route, cookieString, embedded } = {}) {
  try {
    const Sentry = await import('@sentry/nuxt')
    if (!Sentry.getClient?.()) return

    const routeName = typeof route === 'string' && route ? route : 'unknown'
    Sentry.withScope((scope) => {
      scope.setFingerprint(['hydration-sign-out'])
      scope.setLevel('error')
      scope.setTag('auth.route', routeName)
      scope.setContext('hydration_sign_out', {
        route: routeName,
        embedded: Boolean(embedded),
        ...describeCookies(cookieString),
      })
      Sentry.captureException(new NamedDiagnosticError(
        'HydrationSignOut',
        `Sent to sign in while hydrating a page the server rendered signed in (${routeName})`,
      ))
    })
  } catch {
    // Reporting is best-effort and must stay invisible to the visitor.
  }
}
