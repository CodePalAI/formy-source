// h3's getRequestURL(event) builds the request URL on "http(s)://" and the Host
// header, or the first X-Forwarded-Host entry for callers that trust it
// (robots.txt, the changelog feed, nuxt-site-config's origin and so the
// sitemap). It throws "Invalid URL" for a host no URL can have, such as one with
// a space, an unclosed bracket or a port that is not a number. CloudFront
// rejects most of those, but the load balancer passes on any Host it is sent,
// so such a request answered 500 and reported an error.

/**
 * Removes a Host or X-Forwarded-Host that no URL can be built on from the
 * request, read the way getRequestURL reads them, and returns the names
 * removed. getRequestURL then falls back to Host or "localhost" and cannot
 * throw. The result is kept on the event, so later calls return it again.
 *
 * @param {import('h3').H3Event} event
 * @returns {string[]}
 */
export function dropUnparseableHostHeaders(event) {
  if (event.context.unparseableHostHeaders) return event.context.unparseableHostHeaders

  const headers = event.node.req.headers
  const dropped = []
  // h3 reads an empty Host as "localhost".
  if (headers.host && !URL.canParse(`http://${headers.host}`)) dropped.push('host')
  const forwardedHost = String(headers['x-forwarded-host'] || '').split(',')[0].trim()
  if (forwardedHost && !URL.canParse(`http://${forwardedHost}`)) dropped.push('x-forwarded-host')

  for (const name of dropped) delete headers[name]
  event.context.unparseableHostHeaders = dropped
  return dropped
}
