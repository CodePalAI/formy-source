import { isNavigationRequest, withPrivateRevalidation } from '../utils/privateCacheRevalidation.js'

/**
 * Gives SWR HTML an explicit private-cache lifetime on every path that emits
 * one.
 *
 * See `server/utils/privateCacheRevalidation.js` for the why: with no stated
 * lifetime browsers reuse the document on a heuristic and never revalidate, so
 * a deploy that rotates the `/_nuxt` hashes leaves returning visitors on HTML
 * whose chunks 404.
 *
 * ## Why this wraps `setHeader` rather than using `beforeResponse`
 *
 * The obvious hook does not see the response that matters most. On a
 * conditional request Nitro's cached handler calls h3's `handleCacheHeaders`,
 * which writes the 304 headers and returns `undefined`; h3 skips
 * `onBeforeResponse` entirely for an undefined handler result. Verified against
 * a production build by having a `beforeResponse` hook stamp a marker header —
 * it appeared on the 200 and was absent from the 304, which is the response
 * whose `max-age=3600` would otherwise buy another hour of not revalidating.
 *
 * Wrapping `setHeader` catches both: Nitro's cache handler replays the stored
 * headers through it, and so does `handleCacheHeaders`. It also runs at the
 * moment the value is written, so it cannot hit the `ERR_HTTP_HEADERS_SENT`
 * that makes `beforeResponse` hooks here need `canWriteResponseHeaders`.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', (event) => {
    const res = event?.node?.res
    if (typeof res?.setHeader !== 'function') return

    // Subresources keep their own directives: `/_font-proxy/css` deliberately pairs
    // `s-maxage=604800` with `max-age=86400`, and `/_nuxt` is immutable.
    if (!isNavigationRequest(event.node.req?.headers)) return

    const setHeader = res.setHeader.bind(res)
    res.setHeader = (name, value) => {
      try {
        if (String(name).toLowerCase() === 'cache-control') {
          const current = Array.isArray(value) ? value.join(', ') : value
          const next = withPrivateRevalidation(current)
          if (next) return setHeader(name, next)
        }
      } catch (err) {
        // A cache directive is an optimisation. Never let it fail a response
        // that has otherwise rendered successfully.
        console.error('[private-cache-revalidation] failed to apply header', err)
      }
      return setHeader(name, value)
    }
  })
})
