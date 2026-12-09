/**
 * The CloudFront site distribution adds its origin secret to every request it
 * sends to the ALB (infra/terraform/site_cdn.tf), so Nitro receives it too,
 * although only the API reads it (App\Http\Middleware\TrustProxies). Anyone
 * holding it could make the API trust a forged X-Forwarded-For, so it must not
 * travel on in the request headers Sentry attaches to server events.
 */

export const EDGE_SECRET_HEADER = 'x-formy-edge-secret'

/**
 * Removes the edge secret from an event's request headers, whatever their
 * case. Returns the event for chaining.
 *
 * @template T
 * @param {T} event
 * @returns {T}
 */
export function stripEdgeSecret (event) {
  const headers = event?.request?.headers
  if (headers && typeof headers === 'object') {
    for (const name of Object.keys(headers)) {
      if (name.toLowerCase() === EDGE_SECRET_HEADER) {
        delete headers[name]
      }
    }
  }
  return event
}
