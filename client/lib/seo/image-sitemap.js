// <image:image> sitemap entries for the pages that show figures of their own
// (lib/seo/page-images.js, docs/seo/images/README.md).
//
// Which files a page shows is known when the images are rendered:
// data/seo/page-images.generated.js maps each page to its figures' files.
// Where they load from is runtime config (the asset CDN), so the
// `sitemap:input` hook (server/plugins/sitemap-images.js) makes each one the
// absolute URL the page's image element and its ImageObject name. Google reads
// only <image:loc>, so an entry carries nothing else.
import { absolutePublicAssetUrl } from '../public-asset-url.js'
import { normalizePageImagePath, pageBodyFigureStaleKey } from './page-images.js'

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

/**
 * The figure files each page's sitemap entry lists, as its page shows them:
 * its own figures (`pageFigures`, PAGE_FIGURE_IMAGES) unless the build found
 * the page stale, then the figures inside its text (`bodyFigures`,
 * PAGE_BODY_FIGURE_IMAGES: path -> [[id, src], ...]) but those the build
 * found stale one by one (`<path>#<id>`, pageBodyFigureStaleKey). `stale` is
 * runtimeConfig.public.pageImagesStale.
 */
export function pageSitemapFigures(pageFigures, bodyFigures, stale) {
  const hidden = new Set(Array.isArray(stale) ? stale : [])
  const figures = {}
  for (const [path, sources] of Object.entries(pageFigures || {})) {
    if (!hidden.has(path)) figures[path] = [...sources]
  }
  for (const [path, list] of Object.entries(bodyFigures || {})) {
    const sources = list.filter(([id]) => !hidden.has(pageBodyFigureStaleKey(path, id))).map(([, src]) => src)
    if (sources.length) figures[path] = [...new Set([...(figures[path] || []), ...sources])]
  }
  return figures
}

/** A figure file's URL as its page loads it: on the asset CDN when one is set. */
export const sitemapImageUrl = (src, options = {}) => absolutePublicAssetUrl(src, options)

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
