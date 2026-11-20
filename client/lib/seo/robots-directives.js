/**
 * @fileoverview The preview directives of an indexable page's robots meta.
 *
 * Google shows a page with a small image preview and a snippet of its own
 * choosing unless the page says otherwise
 * (https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag#directives).
 * Discover in particular asks for `max-image-preview:large` before it shows a
 * large image (https://developers.google.com/search/docs/appearance/google-discover).
 * Every page Formy wants indexed (`pathIsIndexableMarketingRoute`) therefore
 * allows a large image, a snippet of any length and a video preview of any
 * length. A noindex page never gets them, and neither does a page whose own
 * robots meta already sets a preview limit: Google applies the most
 * restrictive value, so adding a looser one would only contradict it.
 *
 * Plain ESM with no imports, so build scripts and tests can read it too.
 */

export const PREVIEW_ROBOTS_DIRECTIVES = Object.freeze([
  'max-image-preview:large',
  'max-snippet:-1',
  'max-video-preview:-1',
])

// A caller's directive that already decides one of the three previews.
const PREVIEW_DIRECTIVE_CONFLICTS = Object.freeze({
  'max-image-preview': ['max-image-preview', 'noimageindex'],
  'max-snippet': ['max-snippet', 'nosnippet'],
  'max-video-preview': ['max-video-preview', 'nosnippet'],
})

const directivesOf = (robots) => String(robots || '')
  .toLowerCase()
  .split(',')
  .map(directive => directive.trim())
  .filter(Boolean)

/** Whether a robots value keeps the page out of the index. */
export function robotsIsNoindex(robots) {
  return directivesOf(robots).some(directive => directive === 'noindex' || directive === 'none')
}

/**
 * The robots value a page should send: the caller's own value, plus the
 * preview directives when the page is indexable and nothing in the caller's
 * value contradicts them. Returns the caller's value unchanged (null when it
 * had none) for a page that is not indexable.
 */
export function robotsWithPreviewDirectives(robots, { indexable = false } = {}) {
  const base = typeof robots === 'string' ? robots.trim() : ''
  if (!indexable || robotsIsNoindex(base)) {
    return base || null
  }
  const names = directivesOf(base).map(directive => directive.split(':')[0].trim())
  const missing = PREVIEW_ROBOTS_DIRECTIVES.filter((directive) => {
    const name = directive.split(':')[0]
    return !PREVIEW_DIRECTIVE_CONFLICTS[name].some(conflict => names.includes(conflict))
  })
  if (!missing.length) {
    return base || null
  }
  return [base, ...missing].filter(Boolean).join(', ')
}
