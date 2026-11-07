// Every deploy publishes client/public to the asset CDN along with the build
// (deploy-prod.yml, "Upload to the assets bucket"). Once `app.cdnURL` is set,
// a page can load those images and videos from the nearest edge rather than
// from the Node server in us-east-1.
//
// At build time Nuxt rewrites a literal `src="/img/..."` in a template to
// `app.cdnURL`. A bound `:src` only has its value at run time, so it stays a
// request to the page origin unless it is resolved here. Resolve at the
// binding and keep the stored path root-relative: SEO metadata prefixes the
// same path with the site origin for og:image and JSON-LD, and those stay on
// the site.
//
// Only page media moves. /files holds downloads that are linked by their site
// URL, and third-party pages load /widgets by theirs.
const CDN_MEDIA_PATH = /^\/(?:img|video)\//

export function resolvePublicAssetUrl(path, cdnURL) {
  if (typeof path !== 'string' || !CDN_MEDIA_PATH.test(path)) return path

  const base = typeof cdnURL === 'string' ? cdnURL.replace(/\/+$/, '') : ''
  return base ? `${base}${path}` : path
}
