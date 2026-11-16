import { appendResponseHeader, getRequestHeader, getRequestURL, setResponseHeader } from 'h3'
import { indexNowKeyPath, normalizeIndexNowKey, shouldServeIndexNowKey } from '~/lib/seo/indexnow.js'

// Serves the IndexNow key file, `/<key>.txt`, which proves to Bing and the other
// IndexNow engines that the deploy-time submitter speaks for this host. The key
// comes from runtime config (NUXT_INDEXNOW_KEY) instead of a committed file:
// the protocol expects only the site and the engines to know it, and this
// source is published. With no valid key configured, nothing is served.
export default defineEventHandler((event) => {
  const method = event.node.req.method || 'GET'
  if (method !== 'GET' && method !== 'HEAD') return
  const { pathname } = getRequestURL(event)
  if (!pathname.endsWith('.txt')) return

  const config = useRuntimeConfig(event)
  const key = normalizeIndexNowKey(config.indexnowKey)
  if (!key || pathname !== indexNowKeyPath(key)) return

  appendResponseHeader(event, 'Vary', 'User-Custom-Domain')
  if (!shouldServeIndexNowKey({
    host: getRequestHeader(event, 'x-forwarded-host') || getRequestHeader(event, 'host'),
    appUrl: config.public?.appUrl,
    customDomain: Boolean(getRequestHeader(event, 'user-custom-domain')),
  })) return

  setResponseHeader(event, 'Content-Type', 'text/plain; charset=utf-8')
  setResponseHeader(event, 'Cache-Control', 'public, max-age=3600')
  // A verification file, not a page.
  setResponseHeader(event, 'X-Robots-Tag', 'noindex')
  return key
})
