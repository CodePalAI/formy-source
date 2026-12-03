// The tutorial video of one /templates/{slug} page: client/data/templates/videos/<slug>.json,
// written by the production kit (`ftv package`) to the contract in
// client/data/templates/README.md. Its presence is what turns the video on.
//
// This module holds what a page runs: the normalized model it renders and the
// two machine-readable descriptions of the video (the VideoObject in the page
// graph and the <video:video> sitemap entry). Both are built from the same
// model and the same media resolver, so the player, the structured data and
// the sitemap always name the same files. The shape check lives in
// template-page-validation.js, loaded only for a slug that has a file.

import { MIN_CLIP_SECONDS, chapterSpans, isoDuration, israelMidnightIso } from '../video/media-time.js'
import { absoluteTemplateMediaUrl } from './template-media.js'
import { SCHEMA_DIGITAL_SOURCE_TYPE, videoAiDisclosure, withVideoAiDisclosure } from '../seo/ai-media.js'

export const TEMPLATE_VIDEO_SCHEMA = 1
export const TEMPLATE_VIDEO_PLACEMENTS = Object.freeze(['after-preview', 'hero'])
export const DEFAULT_TEMPLATE_VIDEO_PLACEMENT = 'after-preview'
export const TEMPLATE_VIDEO_POSTER_FORMATS = Object.freeze(['jpg', 'webp', 'avif'])
export const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/

const cleanText = (value) => String(value).replace(/\s+/g, ' ').trim()

// The YouTube id, with the brief's `youtube_id` spelling folded in. The shape
// check fails a file whose two spellings disagree.
export function templateVideoYoutubeId(data) {
  return data.youtubeId ?? data.youtube_id ?? null
}

// What a page needs from a valid file, and nothing it does not: the model
// travels to the browser in the SSR payload. Validate the file first.
export function normalizeTemplateVideo(data) {
  return {
    slug: data.slug,
    version: data.version,
    uploadDate: data.uploadDate,
    title: cleanText(data.title),
    description: cleanText(data.description),
    duration: data.duration,
    width: data.width,
    height: data.height,
    media: {
      video: data.media.video,
      poster: {
        jpg: data.media.poster.jpg,
        webp: data.media.poster.webp,
        avif: data.media.poster.avif,
      },
      captions: data.media.captions,
    },
    // The 9:16 cut a phone held upright gets. It shares the main cut's
    // timeline (chapters, cues, captions, ?t= links), so only its files and
    // shape travel.
    portrait: data.portrait
      ? {
          video: data.portrait.video,
          poster: {
            jpg: data.portrait.poster.jpg,
            webp: data.portrait.poster.webp,
            avif: data.portrait.poster.avif,
          },
          width: data.portrait.width,
          height: data.portrait.height,
        }
      : null,
    chapters: data.chapters.map((chapter) => ({ start: chapter.start, title: cleanText(chapter.title) })),
    cues: data.cues.map((cue) => ({ start: cue.start, end: cue.end, text: cleanText(cue.text) })),
    placement: data.placement === 'hero' ? 'hero' : DEFAULT_TEMPLATE_VIDEO_PLACEMENT,
    youtubeId: templateVideoYoutubeId(data),
    // A cut with no generated scene (`ftv package` writes it for a
    // screen-only script): its disclosure says only the voice is generated.
    ...(data.screenOnly === true ? { screenOnly: true } : {}),
    // Written by hand, never by the kit: what the poster frame shows. A
    // re-cut brings a new poster, so its alt is written again.
    ...(typeof data.posterAlt === 'string' && data.posterAlt.trim() ? { posterAlt: cleanText(data.posterAlt) } : {}),
  }
}

export function templateVideoYoutube(youtubeId) {
  if (typeof youtubeId !== 'string' || !YOUTUBE_ID_PATTERN.test(youtubeId)) return null
  return {
    watchUrl: `https://www.youtube.com/watch?v=${youtubeId}`,
    embedUrl: `https://www.youtube.com/embed/${youtubeId}`,
  }
}

// Chapters with their end times: a chapter ends where the next one starts.
export function templateVideoChapters(video) {
  return chapterSpans(video)
}

// The narration as one text: the cues are exactly the burned-in captions.
export function templateVideoTranscript(video) {
  return video.cues.map((cue) => cue.text).join(' ')
}

// The same narration grouped under the chapter each cue starts in, for the
// readable transcript on the page.
export function templateVideoTranscriptSections(video) {
  return templateVideoChapters(video)
    .map((chapter, index, chapters) => ({
      title: chapter.title,
      start: chapter.start,
      text: video.cues
        .filter((cue) => cue.start >= chapter.start && (index === chapters.length - 1 || cue.start < chapter.end))
        .map((cue) => cue.text)
        .join(' '),
    }))
    .filter((section) => section.text)
}

// Key moments: one Clip per chapter, on the page's own URL with `?t=`. Offsets
// are whole seconds, and a clip ends where the next one starts.
export function templateVideoClips(video, canonicalUrl) {
  if (!canonicalUrl || video.duration < MIN_CLIP_SECONDS || video.chapters.length < 2) return []
  const chapters = templateVideoChapters(video)
  return chapters.map((chapter, index) => {
    const startOffset = Math.floor(chapter.start)
    return {
      '@type': 'Clip',
      name: chapter.title,
      startOffset,
      endOffset: index < chapters.length - 1 ? Math.floor(chapters[index + 1].start) : Math.ceil(video.duration),
      url: `${canonicalUrl}?t=${startOffset}`,
    }
  })
}

// The VideoObject for the page graph. Its @id is <canonical>#video, which the
// page's WebPage and CreativeWork nodes point at.
export function buildTemplateVideoObject(video, {
  canonicalUrl,
  origin = '',
  baseUrl = '',
  cdnURL = '',
} = {}) {
  if (!video || !canonicalUrl) return null
  const site = String(origin || '').replace(/\/+$/, '')
  const media = (basename) => absoluteTemplateMediaUrl(basename, { baseUrl, cdnURL, origin: site })
  const thumbnailUrl = TEMPLATE_VIDEO_POSTER_FORMATS.map((format) => media(video.media.poster[format])).filter(Boolean)
  const contentUrl = media(video.media.video)
  const youtube = templateVideoYoutube(video.youtubeId)
  const uploadDate = israelMidnightIso(video.uploadDate)
  if (!thumbnailUrl.length || !uploadDate || !(contentUrl || youtube)) return null

  const object = {
    '@type': 'VideoObject',
    '@id': `${canonicalUrl}#video`,
    name: video.title,
    // TemplateVideo.vue shows the same disclosure next to the player: a
    // synthetic voice, and generated opening and closing scenes unless the
    // cut is screen-only.
    description: withVideoAiDisclosure(video.description, videoAiDisclosure(video)),
    digitalSourceType: SCHEMA_DIGITAL_SOURCE_TYPE.compositeSynthetic,
    inLanguage: 'he-IL',
    thumbnailUrl,
    uploadDate,
    duration: isoDuration(video.duration),
    ...(contentUrl ? { contentUrl } : {}),
    ...(youtube ? { embedUrl: youtube.embedUrl } : {}),
    url: canonicalUrl,
    isFamilyFriendly: true,
    transcript: templateVideoTranscript(video),
    ...(site ? { publisher: { '@id': `${site}/#organization` } } : {}),
    ...(youtube ? { sameAs: [youtube.watchUrl] } : {}),
  }
  const clips = templateVideoClips(video, canonicalUrl)
  if (clips.length) object.hasPart = clips
  // Google reads key moments only from a video of 30 seconds or more.
  if (video.duration >= MIN_CLIP_SECONDS) {
    object.potentialAction = {
      '@type': 'SeekToAction',
      target: `${canonicalUrl}?t={seek_to_second_number}`,
      'startOffset-input': 'required name=seek_to_second_number',
    }
  }
  return object
}

// One <video:video> entry for @nuxtjs/sitemap. Every URL is absolute: the
// module does not resolve thumbnail_loc against the site.
export function buildTemplateVideoSitemapEntry(video, { origin = '', baseUrl = '', cdnURL = '' } = {}) {
  if (!video) return null
  const site = String(origin || '').replace(/\/+$/, '')
  const media = (basename) => absoluteTemplateMediaUrl(basename, { baseUrl, cdnURL, origin: site })
  const thumbnail = media(video.media.poster.jpg)
  const content = media(video.media.video)
  const youtube = templateVideoYoutube(video.youtubeId)
  const publicationDate = israelMidnightIso(video.uploadDate)
  if (!thumbnail || !(content || youtube) || !publicationDate) return null
  return {
    title: video.title,
    thumbnail_loc: thumbnail,
    description: withVideoAiDisclosure(video.description, videoAiDisclosure(video)),
    ...(content ? { content_loc: content } : {}),
    ...(youtube ? { player_loc: youtube.embedUrl } : {}),
    duration: Math.max(1, Math.round(video.duration)),
    publication_date: publicationDate,
    family_friendly: 'yes',
    requires_subscription: 'no',
    live: 'no',
  }
}
