/**
 * Gives SWR HTML an explicit, honest private-cache lifetime.
 *
 * ## The gap
 *
 * Nitro emits `Cache-Control: s-maxage=3600, stale-while-revalidate=600` for
 * SWR routes. Both are *shared*-cache instructions: `s-maxage` applies only to
 * shared caches, and `stale-while-revalidate` governs how long a stale entry
 * may still be served. Neither states a lifetime for a browser's private cache.
 *
 * With no stated private lifetime, RFC 9111 section 4.2.2 lets a cache invent
 * one, and browsers do — they derive it from `Last-Modified` and then reuse the
 * document *without revalidating*. Measured against production, a plain
 * re-navigation to an already-visited page reported `transferSize: 0`,
 * `deliveryType: "cache"`: the request never left the browser.
 *
 * The revalidated path has the same problem from the other side. When the
 * browser does send a conditional request, h3's `handleCacheHeaders` answers
 * `304` with `public, max-age=3600, s-maxage=3600`. Per RFC 9111 section 4.3.4
 * the browser folds those headers into its stored entry, so one revalidation
 * buys another hour of *not* revalidating.
 *
 * ## Why that breaks the app
 *
 * Every deploy rewrites most of the hashed filenames under `/_nuxt` (Rollup
 * cascades a changed chunk's hash through everything that imports it), and the
 * running image only ever contains the current build. A document replayed from
 * a browser cache after a deploy therefore points at chunks that now 404 and
 * dies with "Failed to fetch dynamically imported module", leaving
 * `plugins/0.error-handler.client.js` to spend a reload escaping it.
 *
 * Bounding the *stale* window (`boundSwrStaleWindow` in nuxt.config) fixed
 * shared caches replaying an expired document. This is the private half of the
 * same defect: a document that is never revalidated at all.
 *
 * ## The fix
 *
 * State the private lifetime instead of leaving it to a heuristic:
 * `max-age=0, must-revalidate`. The browser revalidates before reuse, and the
 * response already carries an ETag, so a still-good entry costs one 304 (~300
 * bytes — the same conditional request a reload already makes today). Shared
 * caches are untouched, so `s-maxage` keeps the SWR latency win.
 */

/** Directives that already constrain reuse, or opt out of caching entirely. */
const ALREADY_CONSTRAINED = ['no-store', 'no-cache', 'must-revalidate', 'private']

/**
 * Returns the Cache-Control value to send, or `null` to leave it unchanged.
 *
 * Only responses that instruct a shared cache (`s-maxage`) are rewritten, which
 * is the SWR shape. Immutable `/_nuxt` assets carry `max-age=31536000` and no
 * `s-maxage`, so they never match — rewriting those would throw away the
 * content-addressed caching the whole build depends on.
 *
 * An existing `max-age` is *replaced* rather than deferred to, because the one
 * response pairing it with `s-maxage` here is h3's 304, whose `max-age=3600` is
 * precisely what lets a browser skip revalidating for an hour. Callers must
 * therefore apply this only to navigation requests: `/_font-proxy/css` legitimately
 * ships `public, max-age=86400, s-maxage=604800` and has to keep it.
 */
export function withPrivateRevalidation(cacheControl) {
  if (typeof cacheControl !== 'string') return null

  const value = cacheControl.trim()
  if (!value) return null

  const directives = value.split(',').map(part => part.trim()).filter(Boolean)
  const lower = directives.map(d => d.toLowerCase())
  const has = name => lower.some(d => d === name || d.startsWith(`${name}=`))

  if (!has('s-maxage')) return null
  if (ALREADY_CONSTRAINED.some(has)) return null

  const rewritten = directives.map(directive =>
    directive.toLowerCase().startsWith('max-age=') ? 'max-age=0' : directive,
  )
  if (!rewritten.some(d => d.toLowerCase() === 'max-age=0')) {
    rewritten.push('max-age=0')
  }
  rewritten.push('must-revalidate')

  return rewritten.join(', ')
}

/**
 * True for requests whose response is a page the browser will navigate to.
 *
 * `sec-fetch-dest` is the precise signal and every current browser sends it;
 * the `Accept` check covers crawlers and older clients. Subresources such as
 * `/_font-proxy/css` match neither, which is what keeps their deliberate `max-age`
 * intact.
 */
export function isNavigationRequest(headers) {
  if (!headers) return false

  const dest = headers['sec-fetch-dest']
  if (typeof dest === 'string' && dest) return dest === 'document'

  const accept = headers.accept
  return typeof accept === 'string' && accept.includes('text/html')
}
