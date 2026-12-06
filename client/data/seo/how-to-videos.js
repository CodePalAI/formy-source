// Hebrew how-to videos (growth board #43): the source of truth for the
// /videos hub, the /videos/{slug} watch pages, the clips embedded on feature
// pages and the metadata prepared for the YouTube channel.
//
// Every walkthrough is a real screen recording of the product on a local stack
// with demo data only, made by client/scripts/how-to-videos/ (see its README),
// then cut into a narrated edit: title cards around the recording. Every cut
// is `screenOnly` since 2026-10-19; the first cuts also opened and closed on
// a short generated scene.
// The narration is burned into the picture as Hebrew captions and also ships
// as a .he.vtt track. The timing data (duration, chapters, captions) is
// generated from the same edit timeline that rendered the files, so the
// captions, the transcript on the page and the structured data cannot drift
// from the video.
//
// Editorial guardrails (docs/competitive/positioning-and-claims.md):
// - Describe only what the clip shows. The user shares links over WhatsApp
//   themselves; Formy does not send WhatsApp messages.
// - No legal-tier, compliance or certification claims.
// - `uploadDate` is the day the recording a clip shows first went live on the
//   site. A new recording is a new upload; a re-cut of the same recording, or
//   a copy edit, keeps the date. It is never earlier than the recording, and
//   it is not the page's modification date.
// - `recordedAt` (the timeline) is stamped when the first cut of a recording
//   is made: the day its screens were recorded, or just after. A re-cut of
//   the same recording keeps it. The watch page shows its month in Israel as
//   "הוקלט ב...".

import { howToVideoCatalog } from './how-to-videos.catalog.js'

export { HOW_TO_VIDEO_TOPICS } from './how-to-videos.catalog.js'
import timeline from './how-to-videos.timeline.json'
import { resolvePublicAssetUrl } from '../../lib/public-asset-url.js'
import { MIN_CLIP_SECONDS, chapterSpans, isoDuration, israelCalendarDay } from '../../lib/video/media-time.js'
import { SCHEMA_DIGITAL_SOURCE_TYPE, videoAiDisclosure, withVideoAiDisclosure } from '../../lib/seo/ai-media.js'

// Shared with the template tutorials, which use the same timeline keys.
export { MIN_CLIP_SECONDS, chapterSpans, clockTime, durationLabel, isoDuration } from '../../lib/video/media-time.js'

export const HOW_TO_VIDEO_DIR = '/video/how-to'
// Captions sit beside the clips but are loaded from the page origin: the
// player gives the <track> the raw path, not the CDN URL, because a
// cross-origin track needs CORS plus a text/vtt type and the origin already
// serves both. Not a separate top-level public folder: deploy-prod.yml
// invalidates two CloudFront wildcards per top-level folder, and CloudFront
// refuses more than 15 in progress.
export const HOW_TO_CAPTIONS_DIR = HOW_TO_VIDEO_DIR

// The day the recordings in the ten launch clips went live. The first, silent
// recordings went up on 2026-10-10. The narrated cut that went live on
// 2026-10-13 (b3142efcc) brought new recordings, made with the --raw capture
// mode committed that morning (f49bd1429), and the screen-only re-cut of
// 2026-10-19 kept them. A clip added later gets its own date.
const LAUNCH_RECORDINGS_PUBLISHED = '2026-10-13'

export const howToVideos = howToVideoCatalog.map((entry) => {
  const recorded = timeline[entry.slug]
  if (!recorded) throw new Error(`how-to video ${entry.slug} has no recorded timeline`)
  const recordedDay = israelCalendarDay(recorded.recordedAt)
  if (!recordedDay) throw new Error(`how-to video ${entry.slug} has no valid recordedAt`)
  return {
    ...entry,
    uploadDate: entry.uploadDate || LAUNCH_RECORDINGS_PUBLISHED,
    recordedAt: recorded.recordedAt,
    // 'YYYY-MM' in Israel: the page says the month, never the day.
    recordedMonth: recordedDay.slice(0, 7),
    duration: recorded.duration,
    chapters: recorded.chapters,
    cues: recorded.cues,
    // File names carry the recording's version: the asset CDN caches public
    // files as immutable, so a re-recorded clip must arrive under a new URL
    // together with its poster and captions.
    video: `${HOW_TO_VIDEO_DIR}/${entry.slug}.${recorded.version}.mp4`,
    poster: `${HOW_TO_VIDEO_DIR}/${entry.slug}.${recorded.version}.jpg`,
    captions: `${HOW_TO_CAPTIONS_DIR}/${entry.slug}.${recorded.version}.he.vtt`,
    posterAlt: posterAltFor(entry, recorded.version),
    path: `/videos/${entry.slug}`,
    youtubeUrl: entry.youtubeId ? `https://www.youtube.com/watch?v=${entry.youtubeId}` : null,
    // The YouTube player, as the video sitemap's player_loc names it.
    youtubeEmbedUrl: entry.youtubeId ? `https://www.youtube.com/embed/${entry.youtubeId}` : null,
  }
})

// The description of a clip's poster, only while it describes this recording's
// poster (the catalog's `posterAlt`); null otherwise, and the page says the title.
export function posterAltFor(entry, version) {
  const alt = entry?.posterAlt
  return alt && alt.version === version && typeof alt.text === 'string' && alt.text.trim() ? alt.text : null
}

export function getHowToVideo(slug) {
  return howToVideos.find((video) => video.slug === slug) || null
}

// The narration without the opening and closing cards, which repeat the title
// and the summary: the transcript shown on the watch page.
export function transcriptCues(video) {
  return video.cues.filter((cue, index) => !(index === 0 && cue.text === video.title))
}

// Absolute URL of a public file exactly as the player loads it: the asset CDN
// when one is configured, otherwise the site origin. Structured data, Open
// Graph and the <video> element must name the same thumbnail and file.
export function publicMediaUrl(path, { origin = '', cdnURL = '' } = {}) {
  const resolved = resolvePublicAssetUrl(path, cdnURL)
  return /^https?:\/\//.test(resolved) ? resolved : `${String(origin || '').replace(/\/$/, '')}${resolved}`
}

// One VideoObject per clip. The watch page is the canonical home of the clip,
// so every page that shows it describes the same entity by the same @id.
// Key moments (Clip) are only valid on the watch page itself: Google requires
// a clip URL on the same path as the video.
export function buildVideoObject(video, origin, { cdnURL = '', clips = true } = {}) {
  const site = String(origin || '').replace(/\/$/, '')
  const pageUrl = `${site}${video.path}`
  const media = (path) => publicMediaUrl(path, { origin: site, cdnURL })
  const object = {
    '@type': 'VideoObject',
    '@id': `${pageUrl}#video`,
    name: video.title,
    // The page shows the same disclosure next to the player: a synthetic
    // voice, and generated opening and closing scenes unless the cut is
    // screen-only, as every how-to cut is (lib/seo/ai-media.js).
    description: withVideoAiDisclosure(video.description, videoAiDisclosure(video)),
    digitalSourceType: SCHEMA_DIGITAL_SOURCE_TYPE.compositeSynthetic,
    inLanguage: 'he-IL',
    thumbnailUrl: [media(video.poster)],
    // A date in Israel time; Google asks for a time zone rather than guessing one.
    uploadDate: `${video.uploadDate}T00:00:00+03:00`,
    duration: isoDuration(video.duration),
    contentUrl: media(video.video),
    // The same cut in the YouTube player: a player URL, never the watch page
    // the clip lives on, which stays its canonical home (url). The template
    // videos and the video sitemap's player_loc name the same player.
    embedUrl: video.youtubeEmbedUrl || undefined,
    url: pageUrl,
    isFamilyFriendly: true,
    publisher: site ? { '@id': `${site}/#organization` } : undefined,
    // The same cut on the Formy YouTube channel.
    sameAs: video.youtubeUrl ? [video.youtubeUrl] : undefined,
  }
  if (clips && video.duration >= MIN_CLIP_SECONDS && video.chapters.length > 1) {
    object.hasPart = chapterSpans(video).map((chapter) => ({
      '@type': 'Clip',
      name: chapter.title,
      startOffset: Math.floor(chapter.start),
      endOffset: Math.ceil(chapter.end),
      url: `${pageUrl}?t=${Math.floor(chapter.start)}`,
    }))
  }
  return object
}
