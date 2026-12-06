/**
 * A page whose server render ran on data that was not all there yet is still
 * served, but never kept in Nitro's response cache, so an SWR route cannot
 * hand it to every visitor and crawler for the rest of the cache window.
 *
 * Nitro keeps a rendered response unless its entry fails validation
 * (defineCachedEventHandler in nitropack/dist/runtime/internal/cache.mjs): a
 * status of 400 or more, no body, or an etag or last-modified that is the
 * literal string "undefined". A page that should still answer 200 has only
 * the etag to say so, and the check runs on every read as well as every write,
 * so such an entry is never served from the cache either.
 *
 * The render marks its response (markRenderIncomplete); the server plugin
 * server/plugins/incomplete-render.js keeps that marker from reaching the
 * visitor (guardIncompleteRender), sends the page with no-store and names it
 * in X-Formy-Render.
 */

export const INCOMPLETE_RENDER_ETAG = 'undefined'
export const INCOMPLETE_RENDER_HEADER = 'X-Formy-Render'

/**
 * Marks the response of the page `ssrContext` (nuxtApp.ssrContext) renders as
 * incomplete because of `reason`, and logs it. False, with nothing changed,
 * outside a server render.
 */
export function markRenderIncomplete(ssrContext, reason) {
  const res = ssrContext?.event?.node?.res
  if (typeof res?.setHeader !== 'function') return false
  try {
    res.setHeader('etag', INCOMPLETE_RENDER_ETAG)
  } catch (error) {
    console.error('[incomplete-render] could not mark the response', error?.message || error)
    return false
  }
  const path = ssrContext.url || ssrContext.event?.path || ''
  console.warn(`[incomplete-render] ${path}: ${reason}; served without caching`)
  return true
}

/**
 * Wraps a response's setHeader so a marked render reaches the visitor
 * without the marker: no etag, Cache-Control no-store whatever the route rule
 * says, and X-Formy-Render: incomplete. It sends no Last-Modified either, so
 * a client that kept the page anyway cannot revalidate it into a 304 against
 * an older complete one. Any other response is untouched. Never throws: a
 * header is not worth failing a page for.
 */
export function guardIncompleteRender(res) {
  if (typeof res?.setHeader !== 'function') return
  const setHeader = res.setHeader.bind(res)
  let incomplete = false
  res.setHeader = (name, value) => {
    try {
      const header = String(name).toLowerCase()
      if (header === 'etag' && value === INCOMPLETE_RENDER_ETAG) {
        if (!incomplete) {
          incomplete = true
          setHeader(INCOMPLETE_RENDER_HEADER, 'incomplete')
          // Nitro may have set these already (h3's handleCacheHeaders).
          setHeader('cache-control', 'no-store')
          res.removeHeader?.('last-modified')
        }
        return res
      }
      if (incomplete && header === 'cache-control') return setHeader(name, 'no-store')
      if (incomplete && header === 'last-modified') return res
    } catch (error) {
      console.error('[incomplete-render] could not guard the response', error?.message || error)
    }
    return setHeader(name, value)
  }
}
