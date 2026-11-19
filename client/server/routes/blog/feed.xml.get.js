// The blog's RSS 2.0 feed: every post the sitemap lists, newest first, dated
// by the day it was published (client/lib/blog-feed.js builds it from
// data/seo/blog-posts.js, the pages' own data).
//
// The page cache is off for this path (nuxt.config.ts), so the feed answers
// conditional requests itself, with a weak ETag of its own bytes and an hour
// of public caching, as the changelog feed does. Feed readers and assistants
// read it; it is not a page for search results, so it says noindex.
import { createHash } from 'node:crypto'
import { appendResponseHeader, createError, getRequestHeader, getRequestURL, handleCacheHeaders, setHeader } from 'h3'
import { buildBlogFeed } from '~/lib/blog-feed.js'
import { normalizeOrigin } from '~/lib/seo/indexability-contract.js'

export default defineEventHandler((event) => {
  // The marketing site's feed, never a customer's form domain.
  if (getRequestHeader(event, 'user-custom-domain')) {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }

  const config = useRuntimeConfig(event)
  const origin = normalizeOrigin(config.public?.appUrl) || getRequestURL(event, { xForwardedHost: true }).origin
  const { xml } = buildBlogFeed({ origin })
  const etag = `W/"${createHash('sha256').update(xml).digest('hex').slice(0, 32)}"`

  setHeader(event, 'Content-Type', 'application/rss+xml; charset=utf-8')
  setHeader(event, 'X-Robots-Tag', 'noindex, follow')
  appendResponseHeader(event, 'Vary', 'User-Custom-Domain')
  if (handleCacheHeaders(event, { etag, maxAge: 3600 })) {
    return null
  }
  return xml
})
