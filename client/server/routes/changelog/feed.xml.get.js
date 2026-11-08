// The changelog's RSS 2.0 feed (SEO + GEO plan item #33): every entry of
// client/data/changelog, newest first, dated by the day its change went live
// on formy.co.il (client/lib/changelog.js builds it). Its plan lines are read
// from the same live plan matrix and switches the pages use, through the
// cached /api/feature-flags handler; when that is unavailable they fall back
// to the bundled plan matrix and the verified production state.
//
// The page cache is off for this path (nuxt.config.ts), so the feed answers
// conditional requests itself, with an ETag of its own bytes and an hour of
// public caching. The validator is weak because the response may be
// compressed. There is no Last-Modified: the bytes also change with the live
// plan matrix, which no date in the data records, and a day-only date would
// answer 304 to a same-day correction. Feed readers and assistants read it;
// it is not a page for search results, so it says noindex.
import { createHash } from 'node:crypto'
import { appendResponseHeader, createError, getRequestHeader, getRequestURL, handleCacheHeaders, setHeader } from 'h3'
import { buildChangelogFeed } from '~/lib/changelog.js'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix.js'
import { normalizeOrigin } from '~/lib/seo/indexability-contract.js'

async function liveFlags() {
  try {
    const flags = await $fetch('/api/feature-flags')
    return flags && typeof flags === 'object' ? flags : {}
  }
  catch {
    return {}
  }
}

export default defineEventHandler(async (event) => {
  // The marketing site's feed, never a customer's form domain.
  if (getRequestHeader(event, 'user-custom-domain')) {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }

  const config = useRuntimeConfig(event)
  const origin = normalizeOrigin(config.public?.appUrl) || getRequestURL(event, { xForwardedHost: true }).origin
  const flags = await liveFlags()
  const matrix = flags.plans?.tiers ? flags.plans : FALLBACK_PLAN_MATRIX
  const { xml } = buildChangelogFeed({ origin, matrix, flags })
  const etag = `W/"${createHash('sha256').update(xml).digest('hex').slice(0, 32)}"`

  setHeader(event, 'Content-Type', 'application/rss+xml; charset=utf-8')
  setHeader(event, 'X-Robots-Tag', 'noindex, follow')
  appendResponseHeader(event, 'Vary', 'User-Custom-Domain')
  if (handleCacheHeaders(event, { etag, maxAge: 3600 })) {
    return null
  }
  return xml
})
