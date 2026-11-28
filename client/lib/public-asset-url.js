// Every deploy publishes client/public to the asset CDN along with the build
// (deploy-prod.yml, "Upload to the assets bucket"). Once `app.cdnURL` is set,
// a page can load those images and videos from the nearest edge rather than
// from the Node server in us-east-1.
//
// At build time Nuxt rewrites a literal `src="/img/..."` in a template to
// `app.cdnURL`. A bound `:src` only has its value at run time, so it stays a
// request to the page origin unless it is resolved here. Resolve at the
// binding and keep the stored path root-relative.
//
// Metadata names an image in one of two ways. og:image and twitter:image
// stay on the site origin: social crawlers cache a preview by its URL, and
// the cards are kept there (docs/seo/social-images.md). An image the page
// shows is named in its JSON-LD and in the image sitemap by the URL its image
// element loads (absolutePublicAssetUrl), so a search engine meets each image
// under one URL.
//
// Only page media moves. /files holds downloads that are linked by their site
// URL, and third-party pages load /widgets by theirs.
const CDN_MEDIA_PATH = /^\/(?:img|video)\//

export function resolvePublicAssetUrl(path, cdnURL) {
  if (typeof path !== 'string' || !CDN_MEDIA_PATH.test(path)) return path

  const base = typeof cdnURL === 'string' ? cdnURL.replace(/\/+$/, '') : ''
  return base ? `${base}${path}` : path
}

/**
 * The absolute URL a page's image element loads for a public-folder path: on
 * the asset CDN when one is set, otherwise on the site origin. Null when
 * neither gives an absolute URL.
 */
export function absolutePublicAssetUrl(path, { origin = '', cdnURL = '' } = {}) {
  const resolved = resolvePublicAssetUrl(path, cdnURL)
  if (typeof resolved !== 'string' || !resolved) return null
  if (/^https?:\/\//i.test(resolved)) return resolved
  const site = String(origin || '').replace(/\/+$/, '')
  return site && resolved.startsWith('/') ? `${site}${resolved}` : null
}
