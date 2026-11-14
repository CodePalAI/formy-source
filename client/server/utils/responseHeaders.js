// Guard for `beforeResponse` hooks that write Node response headers.
//
// Nitro's cached (SWR/ISR) event handler deliberately returns a body even when
// the response has already gone out:
//
//   const response = await _cachedHandler(event)
//   if (event.node.res.headersSent || event.node.res.writableEnded) {
//     return response.body
//   }
//
// (nitropack/dist/runtime/internal/cache.mjs). h3 only skips `onBeforeResponse`
// when a handler returns `undefined`, so a non-undefined body on an
// already-flushed response still runs every `beforeResponse` hook. Any
// `setResponseHeader`/`appendResponseHeader` in those hooks then hits
// `ERR_HTTP_HEADERS_SENT`, which h3 surfaces as a 500 on a request the visitor
// had already received in full.
//
// Every hook that touches response headers must check this first.
export function canWriteResponseHeaders(event) {
  const res = event?.node?.res
  if (!res) return false
  return !res.headersSent && !res.writableEnded && !res.finished
}
