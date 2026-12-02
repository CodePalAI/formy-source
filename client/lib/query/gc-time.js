// How long an unused query stays cached (TanStack's gcTime), by default.
//
// The browser keeps one QueryClient for the whole visit, so ten minutes lets
// a back navigation reuse what an earlier page fetched.
//
// The server builds a QueryClient for every request, and every query it
// fetches arms a gcTime timer. Until that timer fires, it keeps the query
// alive, and through the query's function, the whole request. A finite
// server gcTime therefore held each template render (about 5 MB) in memory
// for ten minutes, and crawler bursts ran the SSR heap out of memory
// (2026-10-10 and 2026-10-14). Infinity arms no timer, so a request's cache
// is garbage once its page is rendered. It is TanStack's own default on the
// server.
export const CLIENT_QUERY_GC_TIME = 10 * 60 * 1000

export function defaultQueryGcTime({ server }) {
  return server ? Infinity : CLIENT_QUERY_GC_TIME
}
