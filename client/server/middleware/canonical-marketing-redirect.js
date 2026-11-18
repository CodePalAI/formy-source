import { createError, getRequestHeader, getRequestURL, setResponseHeader, setResponseStatus } from 'h3'
import { canonicalMarketingLocation } from '~/lib/seo/internal-ref.js'
import {
  isKnownNonProductionIndexHost,
  isProductionIndexHost,
  normalizeIndexHost,
  retiredMarketingPage,
} from '~/lib/seo/indexability-contract.js'

export default defineEventHandler((event) => {
  const method = event.node.req.method || 'GET'
  if (method !== 'GET' && method !== 'HEAD') return
  if (getRequestHeader(event, 'user-custom-domain')) return

  const config = useRuntimeConfig(event)
  const host = normalizeIndexHost(getRequestHeader(event, 'x-forwarded-host') || getRequestHeader(event, 'host'))
  const appHost = normalizeIndexHost(config.public?.appUrl)
  const isMainHost = host === appHost || (isProductionIndexHost(host) && (!appHost || isProductionIndexHost(appHost)))
  if (!isMainHost && !isKnownNonProductionIndexHost(host)) return

  const url = getRequestURL(event)
  // A retired page (RETIRED_MARKETING_PAGES) answers 410 in every variant,
  // before a 301 could strip its slash or ref: one response, the final one.
  // Nuxt renders error.vue for it, which offers the page's `next` links.
  if (retiredMarketingPage(url.pathname)) {
    throw createError({ statusCode: 410, statusMessage: 'Gone' })
  }

  const location = canonicalMarketingLocation(url)
  if (!location) return

  setResponseStatus(event, 301)
  setResponseHeader(event, 'Location', location)
  // Let Nitro's beforeResponse hook apply host-aware indexing and cache headers.
  return ''
})
