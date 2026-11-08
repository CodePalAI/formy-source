// <video:video> sitemap entries for the pages that host a video: every
// /templates/{slug} page with a tutorial (client/data/templates/videos/) and
// every /videos/{slug} watch page (data/seo/how-to-videos.js).
//
// The two halves are known at different times. Which URLs carry a video, and
// its metadata, is known when sitemap.js runs at build time; @nuxtjs/sitemap
// serialises that URL list into the server bundle, so each entry carries a
// compact source under SITEMAP_VIDEO_SOURCE. The site origin, the asset CDN
// and the template media base are runtime config in production, so the
// `sitemap:input` hook (server/plugins/sitemap-videos.js) turns each source
// into absolute URLs. The module resolves only `loc` against the site, not
// `thumbnail_loc` or `player_loc`, so every URL here is absolute.

import { resolvePublicAssetUrl } from '../public-asset-url.js'
import { templateMediaBase } from '../templates/template-media.js'
import { buildTemplateVideoSitemapEntry, templateVideoYoutube } from '../templates/template-video-data.js'
import { israelMidnightIso } from '../video/media-time.js'
import { videoAiDisclosure, withVideoAiDisclosure } from './ai-media.js'

export const SITEMAP_VIDEO_SOURCE = '_formyVideo'

// What the sitemap needs from a validated template video, and nothing more:
// the source ships in the server bundle for every template with a video. A
// screen-only cut carries its flag, as a how-to clip does below.
export function templateVideoSitemapSource(video) {
  return {
    kind: 'template',
    title: video.title,
    description: video.description,
    duration: video.duration,
    uploadDate: video.uploadDate,
    youtubeId: video.youtubeId || null,
    media: { video: video.media.video, poster: { jpg: video.media.poster.jpg } },
    ...(video.screenOnly ? { screenOnly: true } : {}),
  }
}

// A how-to clip from data/seo/how-to-videos.js. Its files are public paths
// (/video/how-to/...) that the asset CDN serves once app.cdnURL is set. A
// screen-only cut carries its flag, so its description gets the disclosure
// the watch page shows (lib/seo/ai-media.js).
export function howToVideoSitemapSource(video) {
  return {
    kind: 'public',
    title: video.title,
    description: video.description,
    duration: video.duration,
    uploadDate: video.uploadDate,
    youtubeId: video.youtubeId || null,
    video: video.video,
    poster: video.poster,
    ...(video.screenOnly ? { screenOnly: true } : {}),
  }
}

function absolutePublicUrl(path, { origin, cdnURL }) {
  const resolved = resolvePublicAssetUrl(path, cdnURL)
  if (typeof resolved !== 'string' || !resolved) return null
  if (/^https?:\/\//.test(resolved)) return resolved
  return origin && resolved.startsWith('/') ? `${origin}${resolved}` : null
}

function buildPublicVideoSitemapEntry(source, { origin, cdnURL }) {
  const thumbnail = absolutePublicUrl(source.poster, { origin, cdnURL })
  const content = absolutePublicUrl(source.video, { origin, cdnURL })
  const youtube = templateVideoYoutube(source.youtubeId)
  const publicationDate = israelMidnightIso(source.uploadDate)
  if (!source.title || !source.description || !thumbnail || !(content || youtube) || !publicationDate) return null
  return {
    title: source.title,
    thumbnail_loc: thumbnail,
    description: withVideoAiDisclosure(source.description, videoAiDisclosure(source)),
    ...(content ? { content_loc: content } : {}),
    ...(youtube ? { player_loc: youtube.embedUrl } : {}),
    duration: Math.max(1, Math.round(source.duration)),
    publication_date: publicationDate,
    family_friendly: 'yes',
    requires_subscription: 'no',
    live: 'no',
  }
}

// One <video:video> entry, or null when the source cannot produce a valid one
// (no thumbnail, no playable URL or no date): a page without the entry is
// better than an entry Search Console rejects.
export function resolveSitemapVideo(source, { origin = '', baseUrl = '', cdnURL = '' } = {}) {
  if (!source || typeof source !== 'object') return null
  const site = String(origin || '').replace(/\/+$/, '')
  if (source.kind === 'template') return buildTemplateVideoSitemapEntry(source, { origin: site, baseUrl, cdnURL })
  if (source.kind === 'public') return buildPublicVideoSitemapEntry(source, { origin: site, cdnURL })
  return null
}

// Replaces each entry's source with its resolved `videos` entry. Entries
// without a source pass through untouched; the source key never reaches the
// XML writer, even when it cannot be resolved.
export function attachSitemapVideos(urls, options = {}) {
  if (!Array.isArray(urls)) return urls
  return urls.map((entry) => {
    if (!entry || typeof entry !== 'object' || !(SITEMAP_VIDEO_SOURCE in entry)) return entry
    const { [SITEMAP_VIDEO_SOURCE]: source, ...rest } = entry
    const video = resolveSitemapVideo(source, options)
    if (!video) return rest
    return { ...rest, videos: [...(Array.isArray(rest.videos) ? rest.videos : []), video] }
  })
}

// The date a template page's own files give it (sitemap.js): their last
// commit and the override's `last_reviewed`. The API's sitemap source lists
// the same /templates URL dated by its catalog row alone, and @nuxtjs/sitemap
// merges duplicate URLs with the API entry's fields winning. Every entry for
// that URL is therefore raised to the floor, so the newer date survives
// whichever entry wins. URLs without a floor keep the dates they had.
export const SITEMAP_LASTMOD_FLOOR = '_formyLastmodFloor'

function sitemapEntryPath(entry) {
  const location = entry?.loc ?? entry?.url
  if (typeof location !== 'string' || !location) return null
  let path = location
  if (/^https?:\/\//i.test(location)) {
    try {
      path = new URL(location).pathname
    } catch {
      return null
    }
  }
  return path.replace(/\/+$/, '') || '/'
}

function sitemapDateValue(value) {
  const time = value instanceof Date ? value.getTime() : Date.parse(value)
  return Number.isFinite(time) ? time : null
}

export function applySitemapLastmodFloors(urls) {
  if (!Array.isArray(urls)) return urls
  const floors = new Map()
  for (const entry of urls) {
    if (!entry || typeof entry !== 'object' || !(SITEMAP_LASTMOD_FLOOR in entry)) continue
    const path = sitemapEntryPath(entry)
    const floor = entry[SITEMAP_LASTMOD_FLOOR]
    const time = sitemapDateValue(floor)
    if (!path || time === null) continue
    const current = floors.get(path)
    if (!current || time > current.time) floors.set(path, { time, value: floor })
  }
  return urls.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry
    let result = entry
    if (SITEMAP_LASTMOD_FLOOR in entry) {
      result = { ...entry }
      delete result[SITEMAP_LASTMOD_FLOOR]
    }
    const floor = floors.get(sitemapEntryPath(entry))
    if (!floor) return result
    const lastmod = sitemapDateValue(result.lastmod)
    return lastmod !== null && lastmod >= floor.time ? result : { ...result, lastmod: floor.value }
  })
}

// @nuxtjs/sitemap writes <video:title> before <video:thumbnail_loc>, but the
// video sitemap schema (sitemap-video/1.1) is a sequence that starts with
// thumbnail_loc, title, description. Swap each pair so the file validates;
// everything else the module writes for our fields is already in order.
// Values are XML-escaped, so neither can contain a `<`.
const TITLE_THEN_THUMBNAIL = /(<video:title>[^<]*<\/video:title>)(\s*)(<video:thumbnail_loc>[^<]*<\/video:thumbnail_loc>)/g

export function orderSitemapVideoElements(xml) {
  if (typeof xml !== 'string' || !xml.includes('<video:video>')) return xml
  return xml.replace(TITLE_THEN_THUMBNAIL, '$3$2$1')
}

// The origin, media base and CDN the page itself uses for its VideoObject, so
// the sitemap and the structured data name the same files.
export function sitemapVideoConfig(runtimeConfig, fallbackOrigin = '') {
  return {
    origin: String(runtimeConfig?.public?.appUrl || fallbackOrigin || '').replace(/\/+$/, ''),
    baseUrl: templateMediaBase(runtimeConfig?.public?.templateMedia?.baseUrl),
    cdnURL: runtimeConfig?.app?.cdnURL ?? '',
  }
}
