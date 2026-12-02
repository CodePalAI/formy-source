/**
 * Where the client's `/api` route middleware should send a request that
 * reached the Nuxt server, or null when it should render as usual.
 *
 * In development the API runs on its own origin, so `/api/forms` on the client
 * is sent to `<apiBase>/forms`. In production the load balancer forwards
 * `/api/*` to the API before Nuxt sees it, and `apiBase` is this site's own
 * `/api`, so any redirect from here would point back at the same URL: an
 * endless 301. Two rules prevent that:
 *
 *  - Only the `/api` path segment counts: `/api`, `/api/...` and `/api?...`.
 *    Paths such as `/api-reference/openapi.yaml` or `/apidocs` are the site's
 *    to answer, not API calls.
 *  - No redirect to the URL the request already has.
 *
 * @param {string} fullPath  The route's path, query included.
 * @param {string|undefined} apiBase  `runtimeConfig.public.apiBase`.
 * @param {string|undefined} appUrl  `runtimeConfig.public.appUrl`, this site's origin.
 * @returns {string|null}
 */
export function apiRedirectTarget(fullPath, apiBase, appUrl) {
  if (typeof fullPath !== 'string' || !/^\/api(?:[/?]|$)/.test(fullPath)) return null

  const target = `${apiBase || ''}${fullPath.slice('/api'.length)}`
  if (target === '') return null

  if (appUrl) {
    try {
      if (new URL(target, appUrl).href === new URL(fullPath, appUrl).href) return null
    } catch {
      // A malformed appUrl leaves the loop undetectable, not the redirect wrong.
    }
  }

  return target
}
