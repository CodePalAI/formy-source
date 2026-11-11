import { resolvePublicAssetUrl } from '../public-asset-url.js'

// Where a template tutorial's files load from. Every page, the JSON-LD and the
// video sitemap resolve a basename from client/data/templates/videos/<slug>.json
// through templateMediaUrl, so moving the media is a configuration change, not
// 255 data edits. Two modes, picked by `public.templateMedia.baseUrl`
// (NUXT_PUBLIC_TEMPLATE_MEDIA_BASE_URL) through templateMediaBase:
//
// - Object storage, the production default: an absolute base URL, which is
//   DEFAULT_TEMPLATE_MEDIA_BASE_URL when the setting is unset or empty. That
//   path is a dedicated, versioned bucket behind the asset CDN
//   (infra/terraform/cdn_media.tf) that scripts/template-videos/upload-media.mjs
//   fills once per cut. No video or poster is ever committed to git, and
//   nothing there expires. The default stays out of the runtime config on
//   purpose (runtimeConfig.js): pages carry full file URLs only, never the
//   bare directory.
// - Public folder, for local previews: the setting TEMPLATE_MEDIA_PUBLIC_FOLDER,
//   which templateMediaBase turns into an empty base URL. A basename then
//   resolves to /video/templates/<basename> in client/public, moved to the
//   asset CDN by app.cdnURL exactly like every other bound public media path.
//
// Captions are the exception in both modes: they are committed and always
// load from the page origin, because a cross-origin <track> needs CORS.
export const TEMPLATE_MEDIA_DIR = '/video/templates'

export const DEFAULT_TEMPLATE_MEDIA_BASE_URL = 'https://assets.formy.co.il/media/templates/'

// The NUXT_PUBLIC_TEMPLATE_MEDIA_BASE_URL value that serves the files from
// client/public instead of the bucket.
export const TEMPLATE_MEDIA_PUBLIC_FOLDER = 'public'

// A phone held upright: where a tutorial with a 9:16 cut (`portrait` in its
// data file) shows that cut. One query picks the cut's poster in the player's
// <picture>, its file in the <video> and its hero preload, and shapes the
// player's box (the `phone-portrait` variant in css/app.css, kept equal to
// this by a unit test), so the four never disagree. Plain max-width, which
// every browser that reads a media attribute understands.
export const TEMPLATE_VIDEO_PORTRAIT_MEDIA = '(max-width: 639.98px) and (orientation: portrait)'

// File names are written by the production kit as <slug>.<version>.<ext>.
// Anything else (a path, a URL, a query) is refused rather than resolved.
export const TEMPLATE_MEDIA_BASENAME = /^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:mp4|jpg|webp|avif|he\.vtt)$/

export function isTemplateMediaBasename(value) {
  return typeof value === 'string' && TEMPLATE_MEDIA_BASENAME.test(value)
}

// '' (public-folder mode) or an absolute http(s) base that ends in '/'.
export function normalizeTemplateMediaBase(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  let parsed
  try {
    parsed = new URL(trimmed)
  }
  catch {
    return ''
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.search || parsed.hash) return ''
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`
}

// The URL a page binds to the video element, a poster source or an image.
export function templateMediaUrl(basename, { baseUrl = '', cdnURL = '' } = {}) {
  if (!isTemplateMediaBasename(basename)) return null
  const base = normalizeTemplateMediaBase(baseUrl)
  if (base) return `${base}${basename}`
  return resolvePublicAssetUrl(`${TEMPLATE_MEDIA_DIR}/${basename}`, cdnURL)
}

// The poster's three encodings, as the player's <picture> binds them and, for
// a hero video, as <head> preloads the AVIF one.
export function templatePosterUrls(poster, config) {
  return {
    avif: templateMediaUrl(poster?.avif, config),
    webp: templateMediaUrl(poster?.webp, config),
    jpg: templateMediaUrl(poster?.jpg, config),
  }
}

// Captions: always the page origin, never the CDN or the bucket.
export function templateCaptionsPath(basename) {
  return isTemplateMediaBasename(basename) && basename.endsWith('.he.vtt')
    ? `${TEMPLATE_MEDIA_DIR}/${basename}`
    : null
}

// The same file as an absolute URL, for structured data and the sitemap.
export function absoluteTemplateMediaUrl(basename, { baseUrl = '', cdnURL = '', origin = '' } = {}) {
  const resolved = templateMediaUrl(basename, { baseUrl, cdnURL })
  if (!resolved) return null
  if (/^https?:\/\//.test(resolved)) return resolved
  const site = String(origin || '').replace(/\/+$/, '')
  return site ? `${site}${resolved}` : null
}

// The configured base as templateMediaUrl reads it: TEMPLATE_MEDIA_PUBLIC_FOLDER
// is the public folder (''), an absolute http(s) URL the base itself, and
// anything else, empty included, the media bucket. Empty cannot mean the
// public folder: Nitro writes '' for a null runtime config default
// (provideFallbackValues), and production deploys no media to that folder.
export function templateMediaBase(configured) {
  const value = typeof configured === 'string' ? configured.trim() : ''
  if (value === TEMPLATE_MEDIA_PUBLIC_FOLDER) return ''
  return normalizeTemplateMediaBase(value) || DEFAULT_TEMPLATE_MEDIA_BASE_URL
}

// Reads both settings from a Nuxt runtime config, client or server.
export function templateMediaConfig(runtimeConfig) {
  return {
    baseUrl: templateMediaBase(runtimeConfig?.public?.templateMedia?.baseUrl),
    cdnURL: runtimeConfig?.app?.cdnURL ?? '',
  }
}
