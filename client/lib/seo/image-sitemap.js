// <image:image> sitemap entries for the pages that show figures of their own
// (lib/seo/page-images.js, docs/seo/images/README.md).
//
// Which files a page shows is known when the images are rendered:
// data/seo/page-images.generated.js maps each page to its figures' files.
// Where they load from is runtime config (the asset CDN), so the
// `sitemap:input` hook (server/plugins/sitemap-images.js) makes each one the
// absolute URL the page's image element and its ImageObject name. Google reads
// only <image:loc>, so an entry carries nothing else.
import { resolvePublicAssetUrl } from '../public-asset-url.js'
import { normalizePageImagePath } from './page-images.js'

function entryPath(entry) {
  const location = entry?.loc ?? entry?.url
  if (typeof location !== 'string' || !location) return null
  if (!/^https?:\/\//i.test(location)) return normalizePageImagePath(location)
  try {
    return normalizePageImagePath(new URL(location).pathname)
  } catch {
    return null
  }
}

/** A figure file's URL as its page loads it: on the asset CDN when one is set. */
export function sitemapImageUrl(src, { origin = '', cdnURL = '' } = {}) {
  const resolved = resolvePublicAssetUrl(src, cdnURL)
  if (typeof resolved !== 'string' || !resolved) return null
  if (/^https?:\/\//i.test(resolved)) return resolved
  const site = String(origin || '').replace(/\/+$/, '')
  return site && resolved.startsWith('/') ? `${site}${resolved}` : null
}

/**
 * Adds each page's figures to its sitemap entry. A URL listed by more than one
 * source gets them once, on its first entry: @nuxtjs/sitemap merges the
 * duplicates and unites their image lists.
 */
export function attachSitemapImages(urls, figures, options = {}) {
  if (!Array.isArray(urls) || !figures) return urls
  const attached = new Set()
  return urls.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry
    const path = entryPath(entry)
    const sources = path ? figures[path] : null
    if (!Array.isArray(sources) || attached.has(path)) return entry
    const images = sources.map(src => sitemapImageUrl(src, options)).filter(Boolean)
    if (!images.length) return entry
    attached.add(path)
    const existing = Array.isArray(entry.images) ? entry.images : []
    const known = new Set(existing.map(image => image?.loc))
    return {
      ...entry,
      images: [...existing, ...images.filter(loc => !known.has(loc)).map(loc => ({ loc }))],
    }
  })
}
