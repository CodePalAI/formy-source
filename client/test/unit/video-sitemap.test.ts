import { describe, expect, it, vi } from 'vitest'
import { howToVideos } from '~/data/seo/how-to-videos.js'
import {
  SITEMAP_LASTMOD_FLOOR,
  SITEMAP_VIDEO_SOURCE,
  applySitemapLastmodFloors,
  attachSitemapVideos,
  howToVideoSitemapSource,
  orderSitemapVideoElements,
  resolveSitemapVideo,
  sitemapVideoConfig,
  templateVideoSitemapSource,
} from '~/lib/seo/video-sitemap.js'
import { DEFAULT_TEMPLATE_MEDIA_BASE_URL, TEMPLATE_MEDIA_PUBLIC_FOLDER } from '~/lib/templates/template-media.js'
import { readTemplateVideo } from '~/lib/templates/template-page-validation.js'
import { ownTemplateHeContent, readTemplateContentFiles } from '~/lib/templates/template-content-files.mjs'
import { buildLocalTemplateDetailSitemapEntry, buildTemplateDetailSitemapEntry, getHowToVideoUrls } from '~/sitemap.js'
import { FIXTURE_VERSION, FIXTURE_VIDEO_SLUG, templatePageOverrideFixture, templateVideoFixture } from '../fixtures/template-page-files'
import { SCREEN_ONLY_VIDEO_AI_DISCLOSURE, VIDEO_AI_DISCLOSURE, withVideoAiDisclosure } from '~/lib/seo/ai-media.js'

const ORIGIN = 'https://formy.co.il'
const STORAGE = 'https://assets.formy.co.il/media/templates/'
const CDN = 'https://assets.formy.co.il'
const YOUTUBE_ID = 'dQw4w9WgXcQ'
const base = `${FIXTURE_VIDEO_SLUG}.${FIXTURE_VERSION}`

const templateVideo = (extra = {}) => readTemplateVideo(templateVideoFixture(FIXTURE_VIDEO_SLUG, extra), { slug: FIXTURE_VIDEO_SLUG })

// Google's video sitemap: thumbnail_loc, title and description are required,
// plus content_loc or player_loc; every URL must be absolute.
function expectValidVideoEntry(entry: Record<string, unknown> | null) {
  expect(entry).toBeTruthy()
  const video = entry as Record<string, unknown>
  for (const key of ['thumbnail_loc', 'title', 'description']) expect(video[key], key).toBeTruthy()
  expect(video.content_loc || video.player_loc).toBeTruthy()
  for (const key of ['thumbnail_loc', 'content_loc', 'player_loc']) {
    if (key in video) expect(String(video[key]), key).toMatch(/^https:\/\//)
  }
  expect(Number.isInteger(video.duration)).toBe(true)
  expect(video.duration as number).toBeGreaterThanOrEqual(1)
  expect(video.duration as number).toBeLessThanOrEqual(28800)
  expect(String(video.publication_date)).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00\+0[23]:00$/)
  expect(video).toMatchObject({ family_friendly: 'yes', requires_subscription: 'no', live: 'no' })
}

describe('template video sitemap source', () => {
  it('keeps only what the sitemap needs from the data file', () => {
    const source = templateVideoSitemapSource(templateVideo())
    expect(source).toEqual({
      kind: 'template',
      title: templateVideoFixture().title,
      description: templateVideoFixture().description,
      duration: 47.3,
      uploadDate: '2026-10-06',
      youtubeId: null,
      media: { video: `${base}.mp4`, poster: { jpg: `${base}.jpg` } },
    })
    expect(JSON.parse(JSON.stringify(source))).toEqual(source)
  })

  it('resolves against object storage', () => {
    const entry = resolveSitemapVideo(templateVideoSitemapSource(templateVideo()), { origin: ORIGIN, baseUrl: STORAGE, cdnURL: CDN })
    expectValidVideoEntry(entry)
    expect(entry).toEqual({
      title: templateVideoFixture().title,
      thumbnail_loc: `${STORAGE}${base}.jpg`,
      description: withVideoAiDisclosure(templateVideoFixture().description),
      content_loc: `${STORAGE}${base}.mp4`,
      duration: 47,
      publication_date: '2026-10-06T00:00:00+03:00',
      family_friendly: 'yes',
      requires_subscription: 'no',
      live: 'no',
    })
  })

  it('resolves against the public folder through the asset CDN or the origin', () => {
    const source = templateVideoSitemapSource(templateVideo())
    expect(resolveSitemapVideo(source, { origin: ORIGIN, baseUrl: '', cdnURL: CDN })).toMatchObject({
      thumbnail_loc: `${CDN}/video/templates/${base}.jpg`,
      content_loc: `${CDN}/video/templates/${base}.mp4`,
    })
    expect(resolveSitemapVideo(source, { origin: `${ORIGIN}/`, baseUrl: '', cdnURL: '' })).toMatchObject({
      thumbnail_loc: `${ORIGIN}/video/templates/${base}.jpg`,
      content_loc: `${ORIGIN}/video/templates/${base}.mp4`,
    })
  })

  it('names a player only for a YouTube copy', () => {
    const withYoutube = resolveSitemapVideo(templateVideoSitemapSource(templateVideo({ youtubeId: YOUTUBE_ID })), { origin: ORIGIN, baseUrl: STORAGE })
    expectValidVideoEntry(withYoutube)
    expect(withYoutube?.player_loc).toBe(`https://www.youtube.com/embed/${YOUTUBE_ID}`)
    expect(resolveSitemapVideo(templateVideoSitemapSource(templateVideo()), { origin: ORIGIN, baseUrl: STORAGE })).not.toHaveProperty('player_loc')
  })

  it('carries a screen-only cut\'s flag to the disclosure that ends its description', () => {
    const source = templateVideoSitemapSource(templateVideo({ screenOnly: true }))
    expect(source.screenOnly).toBe(true)
    expect(JSON.parse(JSON.stringify(source))).toEqual(source)
    expect(resolveSitemapVideo(source, { origin: ORIGIN, baseUrl: STORAGE })?.description)
      .toBe(withVideoAiDisclosure(templateVideoFixture().description, SCREEN_ONLY_VIDEO_AI_DISCLOSURE))
  })

  it('dates a winter upload in Israel standard time', () => {
    const entry = resolveSitemapVideo(templateVideoSitemapSource(templateVideo({ uploadDate: '2026-12-01' })), { origin: ORIGIN, baseUrl: STORAGE })
    expect(entry?.publication_date).toBe('2026-12-01T00:00:00+02:00')
  })

  it('drops an entry it cannot make absolute', () => {
    expect(resolveSitemapVideo(templateVideoSitemapSource(templateVideo()), { origin: '', baseUrl: '', cdnURL: '' })).toBeNull()
    expect(resolveSitemapVideo(null)).toBeNull()
    expect(resolveSitemapVideo({ kind: 'unknown' }, { origin: ORIGIN })).toBeNull()
  })
})

describe('how-to video sitemap source', () => {
  const video = howToVideos[0]

  it('resolves through the asset CDN, or the origin without one', () => {
    const source = howToVideoSitemapSource(video)
    const viaCdn = resolveSitemapVideo(source, { origin: ORIGIN, cdnURL: CDN })
    expectValidVideoEntry(viaCdn)
    expect(viaCdn).toMatchObject({
      title: video.title,
      // The AI onboarding video is screen-only, and says what the watch page says.
      description: withVideoAiDisclosure(video.description, SCREEN_ONLY_VIDEO_AI_DISCLOSURE),
      thumbnail_loc: `${CDN}${video.poster}`,
      content_loc: `${CDN}${video.video}`,
      duration: Math.round(video.duration),
      publication_date: `${video.uploadDate}T00:00:00+03:00`,
    })
    expect(resolveSitemapVideo(source, { origin: ORIGIN, cdnURL: '' })).toMatchObject({
      thumbnail_loc: `${ORIGIN}${video.poster}`,
      content_loc: `${ORIGIN}${video.video}`,
    })
  })

  it('ends a clip with generated scenes on the full disclosure', () => {
    // Every how-to video is screen-only since 2026-10-19. A cut with generated
    // scenes, as the template videos still have, would end on the full line.
    expect(howToVideos.filter((entry) => !entry.screenOnly).map((entry) => entry.slug)).toEqual([])
    const scenes = { ...video, screenOnly: false }
    expect(howToVideoSitemapSource(scenes)).not.toHaveProperty('screenOnly')
    expect(resolveSitemapVideo(howToVideoSitemapSource(scenes), { origin: ORIGIN })?.description)
      .toBe(withVideoAiDisclosure(scenes.description, VIDEO_AI_DISCLOSURE))
    expect(howToVideoSitemapSource(video)).toMatchObject({ screenOnly: true })
  })

  it('names a player only for a YouTube copy', () => {
    const plain = resolveSitemapVideo(howToVideoSitemapSource({ ...video, youtubeId: null }), { origin: ORIGIN })
    expect(plain).not.toHaveProperty('player_loc')
    const withYoutube = resolveSitemapVideo(howToVideoSitemapSource({ ...video, youtubeId: YOUTUBE_ID }), { origin: ORIGIN })
    expect(withYoutube?.player_loc).toBe(`https://www.youtube.com/embed/${YOUTUBE_ID}`)
  })

  it('drops an entry without an absolute thumbnail or a date', () => {
    expect(resolveSitemapVideo(howToVideoSitemapSource(video), { origin: '', cdnURL: '' })).toBeNull()
    expect(resolveSitemapVideo(howToVideoSitemapSource({ ...video, uploadDate: 'soon' }), { origin: ORIGIN })).toBeNull()
  })

  it('is attached to every /videos watch page in the sitemap config', () => {
    const urls = getHowToVideoUrls()
    expect(urls).toHaveLength(howToVideos.length)
    expect(howToVideos.length).toBeGreaterThanOrEqual(10)
    for (const entry of urls) {
      const slug = entry.url.replace('/videos/', '')
      const source = entry[SITEMAP_VIDEO_SOURCE]
      expect(source, slug).toEqual(howToVideoSitemapSource(howToVideos.find(item => item.slug === slug)))
      expectValidVideoEntry(resolveSitemapVideo(source, { origin: ORIGIN, cdnURL: CDN }))
    }
  })
})

describe('attachSitemapVideos', () => {
  const source = templateVideoSitemapSource(templateVideo())

  it('replaces the source with a resolved entry and keeps existing videos', () => {
    const existing = { title: 'קיים', thumbnail_loc: `${ORIGIN}/a.jpg`, description: 'קיים', content_loc: `${ORIGIN}/a.mp4` }
    const [entry] = attachSitemapVideos([
      { loc: '/templates/x', videos: [existing], [SITEMAP_VIDEO_SOURCE]: source },
    ], { origin: ORIGIN, baseUrl: STORAGE })
    expect(entry).not.toHaveProperty(SITEMAP_VIDEO_SOURCE)
    expect(entry.videos).toHaveLength(2)
    expect(entry.videos[0]).toBe(existing)
    expect(entry.videos[1].content_loc).toBe(`${STORAGE}${base}.mp4`)
  })

  it('strips a source it cannot resolve without adding a video', () => {
    const [entry] = attachSitemapVideos([{ loc: '/templates/x', [SITEMAP_VIDEO_SOURCE]: source }], {})
    expect(entry).toEqual({ loc: '/templates/x' })
  })

  it('passes other entries through untouched', () => {
    const plain = { loc: '/pricing' }
    const urls = attachSitemapVideos([plain, 'loose-string', null], { origin: ORIGIN })
    expect(urls[0]).toBe(plain)
    expect(urls.slice(1)).toEqual(['loose-string', null])
    expect(attachSitemapVideos(undefined)).toBeUndefined()
  })
})

describe('applySitemapLastmodFloors', () => {
  const FLOOR = '2026-10-12T21:00:00.000Z'
  const noFiles = { videos: new Map(), overrides: new Map() }

  it('is what sitemap.js gives a template page with its own files', () => {
    const slug = 'form-101'
    // Every template has a content file of its own, so even one without a
    // video or an override floors the API row's date with its own.
    const plain = buildLocalTemplateDetailSitemapEntry(slug, noFiles)
    const { [SITEMAP_LASTMOD_FLOOR]: plainFloor, ...plainEntry } = plain
    expect(plainEntry).toEqual(buildTemplateDetailSitemapEntry(slug))
    expect(plainFloor).toBe(plain.lastmod ?? undefined)
    expect(plain).not.toHaveProperty(SITEMAP_VIDEO_SOURCE)
    const undated = buildLocalTemplateDetailSitemapEntry('no-such-template', noFiles)
    expect(undated.lastmod).toBeNull()
    expect(undated).not.toHaveProperty(SITEMAP_LASTMOD_FLOOR)

    const video = readTemplateVideo(templateVideoFixture(slug), { slug })
    // The reviewed date is in the future only so that it is newer than any
    // commit; the validator refuses such a file, so build the read value.
    const override = { ...templatePageOverrideFixture(slug), last_reviewed: '2099-01-01' }
    const reviewed = buildLocalTemplateDetailSitemapEntry(slug, { videos: new Map(), overrides: new Map([[slug, override]]) })
    expect(reviewed.lastmod).toBe('2098-12-31T22:00:00.000Z')
    expect(reviewed[SITEMAP_LASTMOD_FLOOR]).toBe(reviewed.lastmod)
    expect(reviewed).not.toHaveProperty(SITEMAP_VIDEO_SOURCE)

    const withVideo = buildLocalTemplateDetailSitemapEntry(slug, { videos: new Map([[slug, video]]), overrides: new Map() })
    expect(withVideo.lastmod).toBe(plain.lastmod)
    expect(withVideo[SITEMAP_VIDEO_SOURCE]).toEqual(templateVideoSitemapSource(video))
    expect(withVideo[SITEMAP_LASTMOD_FLOOR]).toBe(plain.lastmod ?? undefined)
  })

  it('raises every entry for the URL to the date its own files give it', () => {
    // sitemap.js's own entry, then the API source's entry for the same page.
    const urls = applySitemapLastmodFloors([
      { url: '/templates/x', lastmod: FLOOR, [SITEMAP_LASTMOD_FLOOR]: FLOOR },
      { loc: '/templates/x', lastmod: '2026-08-21T13:16:21+00:00' },
      { loc: `${ORIGIN}/templates/x/` },
    ])
    expect(urls).toEqual([
      { url: '/templates/x', lastmod: FLOOR },
      { loc: '/templates/x', lastmod: FLOOR },
      { loc: `${ORIGIN}/templates/x/`, lastmod: FLOOR },
    ])
  })

  it('keeps a newer date from another source', () => {
    const newer = { loc: '/templates/x', lastmod: '2026-11-01T10:00:00+00:00' }
    const urls = applySitemapLastmodFloors([newer, { url: '/templates/x', lastmod: FLOOR, [SITEMAP_LASTMOD_FLOOR]: FLOOR }])
    expect(urls[0]).toBe(newer)
    expect(urls[1]).toEqual({ url: '/templates/x', lastmod: FLOOR })
  })

  it('leaves every other URL, and a list without floors, as it was', () => {
    const other = { loc: '/templates/y', lastmod: '2026-08-21T13:16:21+00:00' }
    const plain = [{ loc: '/pricing' }, other, 'loose-string', null]
    const urls = applySitemapLastmodFloors([...plain, { url: '/templates/x', [SITEMAP_LASTMOD_FLOOR]: FLOOR }])
    expect(urls.slice(0, 4)).toEqual(plain)
    expect(urls[1]).toBe(other)
    expect(applySitemapLastmodFloors(plain)).toEqual(plain)
    expect(applySitemapLastmodFloors(undefined)).toBeUndefined()
  })

  it('strips a floor that is not a date without dating the page', () => {
    const urls = applySitemapLastmodFloors([
      { url: '/templates/x', [SITEMAP_LASTMOD_FLOOR]: 'not a date' },
      { loc: '/templates/x' },
    ])
    expect(urls).toEqual([{ url: '/templates/x' }, { loc: '/templates/x' }])
  })

  it('keeps every dated template page\'s own date against an older API row', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => [] } as Response)
    try {
      const { default: sitemap } = await import('~/sitemap.js')
      const pages = new Set(Object.keys(ownTemplateHeContent(readTemplateContentFiles())).map(slug => `/templates/${slug}`))
      const templates = (await sitemap.urls()).filter((entry: { url: string }) => pages.has(entry.url))
      // 125 since the 2026-11-26 sweep noindexed the skeleton templates and retired the
      // US-only ones, all of them dated; 110 is the lastmod contract's template floor too.
      expect(templates.length).toBeGreaterThanOrEqual(110)
      for (const entry of templates) expect(entry[SITEMAP_LASTMOD_FLOOR], entry.url).toBe(entry.lastmod ?? undefined)

      // The API source's entries for the same pages, each dated before any
      // edit to the page's content file.
      const dated = templates.filter((entry: { lastmod: string | null }) => entry.lastmod)
      expect(dated.length).toBeGreaterThanOrEqual(110)
      const apiRows = dated.map((entry: { url: string }) => ({ loc: `${ORIGIN}${entry.url}`, lastmod: '2020-01-01T00:00:00+00:00' }))
      const merged = applySitemapLastmodFloors([...templates, ...apiRows]).slice(templates.length)
      expect(merged.map((entry: { lastmod: string }) => entry.lastmod)).toEqual(dated.map((entry: { lastmod: string }) => entry.lastmod))
    }
    finally {
      fetchMock.mockRestore()
    }
  })
})

describe('orderSitemapVideoElements', () => {
  // Exactly what @nuxtjs/sitemap 7 writes for one of our entries.
  const written = [
    '    <url>',
    '        <loc>https://formy.co.il/templates/x</loc>',
    '        <video:video>',
    '            <video:title>כותרת &amp; עוד</video:title>',
    '            <video:thumbnail_loc>https://assets.formy.co.il/media/templates/x.jpg</video:thumbnail_loc>',
    '            <video:description>תיאור</video:description>',
    '            <video:content_loc>https://assets.formy.co.il/media/templates/x.mp4</video:content_loc>',
    '            <video:duration>47</video:duration>',
    '        </video:video>',
    '    </url>',
  ].join('\n')

  it('puts thumbnail_loc first, as the video sitemap schema requires', () => {
    const ordered = orderSitemapVideoElements(written)
    const lines = ordered.split('\n')
    expect(lines[3]).toBe('            <video:thumbnail_loc>https://assets.formy.co.il/media/templates/x.jpg</video:thumbnail_loc>')
    expect(lines[4]).toBe('            <video:title>כותרת &amp; עוד</video:title>')
    expect(ordered.length).toBe(written.length)
  })

  it('is idempotent and leaves a file without videos alone', () => {
    const ordered = orderSitemapVideoElements(written)
    expect(orderSitemapVideoElements(ordered)).toBe(ordered)
    const plain = '<urlset><url><loc>https://formy.co.il/</loc></url></urlset>'
    expect(orderSitemapVideoElements(plain)).toBe(plain)
  })
})

describe('sitemapVideoConfig', () => {
  it('uses the configured site origin, media base and CDN', () => {
    expect(sitemapVideoConfig({ public: { appUrl: 'https://formy.co.il/', templateMedia: { baseUrl: STORAGE } }, app: { cdnURL: CDN } }, 'http://localhost:3000'))
      .toEqual({ origin: ORIGIN, baseUrl: STORAGE, cdnURL: CDN })
  })

  it('falls back to the request origin and the media bucket', () => {
    expect(sitemapVideoConfig({}, 'http://localhost:3000')).toEqual({ origin: 'http://localhost:3000', baseUrl: DEFAULT_TEMPLATE_MEDIA_BASE_URL, cdnURL: '' })
  })

  it('serves the public folder only when the media base asks for it', () => {
    expect(sitemapVideoConfig({ public: { templateMedia: { baseUrl: TEMPLATE_MEDIA_PUBLIC_FOLDER } } }, 'http://localhost:3000').baseUrl).toBe('')
    expect(sitemapVideoConfig({ public: { templateMedia: { baseUrl: '' } } }, 'http://localhost:3000').baseUrl).toBe(DEFAULT_TEMPLATE_MEDIA_BASE_URL)
  })
})
