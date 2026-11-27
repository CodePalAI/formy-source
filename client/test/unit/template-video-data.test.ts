import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_TEMPLATE_MEDIA_BASE_URL,
  TEMPLATE_MEDIA_DIR,
  TEMPLATE_MEDIA_PUBLIC_FOLDER,
  TEMPLATE_VIDEO_PORTRAIT_MEDIA,
  absoluteTemplateMediaUrl,
  isTemplateMediaBasename,
  normalizeTemplateMediaBase,
  templateCaptionsPath,
  templateMediaBase,
  templateMediaConfig,
  templateMediaUrl,
} from '~/lib/templates/template-media.js'
import { readTemplateVideo, validateTemplateVideo } from '~/lib/templates/template-page-validation.js'
import {
  buildTemplateVideoObject,
  buildTemplateVideoSitemapEntry,
  normalizeTemplateVideo,
  templateVideoChapters,
  templateVideoClips,
  templateVideoTranscript,
  templateVideoTranscriptSections,
  templateVideoYoutube,
} from '~/lib/templates/template-video-data.js'
import {
  MIN_CLIP_SECONDS,
  clockTime,
  durationLabel,
  isoDuration,
  israelMidnightIso,
  israelOffsetByRule,
  parseSeekSeconds,
} from '~/lib/video/media-time.js'
import { FIXTURE_VERSION, FIXTURE_VIDEO_SLUG, templateVideoFixture } from '../fixtures/template-page-files'
import { SCREEN_ONLY_VIDEO_AI_DISCLOSURE, VIDEO_AI_DISCLOSURE, withVideoAiDisclosure } from '~/lib/seo/ai-media.js'

// The per-template tutorial video file (client/data/templates/README.md) and
// what the site builds from it. Google's requirements:
// https://developers.google.com/search/docs/appearance/structured-data/video

const ORIGIN = 'https://formy.example'
const CANONICAL = `${ORIGIN}/templates/${FIXTURE_VIDEO_SLUG}`
const MEDIA_BASE = 'https://assets.formy.example/media/templates/'
const base = `${FIXTURE_VIDEO_SLUG}.${FIXTURE_VERSION}`

const errorsOf = (data: unknown, slug = FIXTURE_VIDEO_SLUG) => validateTemplateVideo(data, { slug }).errors
const video = (extra: Record<string, unknown> = {}) => normalizeTemplateVideo(templateVideoFixture(FIXTURE_VIDEO_SLUG, extra))

describe('template video file shape', () => {
  it('accepts the contract example and normalizes it', () => {
    expect(errorsOf(templateVideoFixture())).toEqual([])
    const model = readTemplateVideo(templateVideoFixture(), { slug: FIXTURE_VIDEO_SLUG })
    expect(model).toMatchObject({
      slug: FIXTURE_VIDEO_SLUG,
      placement: 'after-preview',
      youtubeId: null,
      media: { video: `${base}.mp4`, captions: `${base}.he.vtt` },
    })
    // Production metadata stays out of the page payload.
    expect(model).not.toHaveProperty('recordedAt')
    expect(model).not.toHaveProperty('placements')
    expect(model!.media).not.toHaveProperty('bytes')
  })

  it('defaults the placement and accepts the hero', () => {
    const { placement: _placement, ...withoutPlacement } = templateVideoFixture()
    expect(errorsOf(withoutPlacement)).toEqual([])
    expect(normalizeTemplateVideo(withoutPlacement).placement).toBe('after-preview')
    expect(video({ placement: 'hero' }).placement).toBe('hero')
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { placement: 'sidebar' }))).toEqual([
      'placement must be one of after-preview, hero',
    ])
  })

  it('refuses a file that is not the slug it is named after', () => {
    expect(errorsOf(templateVideoFixture(), 'another-template')).toContain(
      `slug "${FIXTURE_VIDEO_SLUG}" does not match the file name "another-template.json"`,
    )
    expect(readTemplateVideo(templateVideoFixture(), { slug: 'another-template' })).toBeNull()
  })

  it.each([
    ['schema', { schema: 2 }, 'schema must be 1'],
    ['version', { version: 'A1B2C3D4' }, 'version must be 8 lowercase hex characters'],
    ['recordedAt', { recordedAt: '2026-10-05 10:00' }, 'recordedAt must be an ISO 8601 timestamp with a zone'],
    ['uploadDate', { uploadDate: '2026-02-30' }, 'uploadDate must be a real YYYY-MM-DD date'],
    ['title', { title: 'א'.repeat(71) }, 'title is 71 characters; the limit is 70'],
    ['short description', { description: 'קצר מדי.' }, 'description is 8 characters; it must be 120-200'],
    ['duration', { duration: 0 }, 'duration must be a positive number of seconds'],
    ['size', { width: 1280.5 }, 'width and height must be positive whole pixels'],
  ])('refuses a bad %s', (_field, extra, message) => {
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, extra))).toContain(message)
  })

  it('accepts only the bare file names the production kit writes', () => {
    const fixture = templateVideoFixture()
    const named = (media: Record<string, unknown>) => errorsOf({ ...fixture, media: { ...fixture.media, ...media } })
    expect(named({ video: `https://cdn.example.test/${base}.mp4` })[0]).toMatch(/^media\.video must be the bare file name/)
    expect(named({ video: `../${base}.mp4` })[0]).toMatch(/^media\.video must be the bare file name/)
    expect(named({ video: `${FIXTURE_VIDEO_SLUG}.ffffffff.mp4` })[0]).toMatch(/^media\.video must be the bare file name/)
    expect(named({ captions: `${base}.vtt` })[0]).toMatch(/^media\.captions must be the bare file name/)
    expect(named({ poster: { jpg: `${base}.jpg`, webp: `${base}.webp` } })[0]).toMatch(/^media\.poster\.avif/)
    expect(named({ bytes: { video: -1 } })).toEqual(['media.bytes.video must be a positive whole number of bytes'])
    // Over the encode budget is a warning for the production kit, not a broken page.
    const heavy = { ...fixture, media: { ...fixture.media, bytes: { video: 17 * 1024 * 1024 } } }
    expect(validateTemplateVideo(heavy, { slug: FIXTURE_VIDEO_SLUG })).toMatchObject({ errors: [] })
    expect(validateTemplateVideo(heavy, { slug: FIXTURE_VIDEO_SLUG }).warnings.join()).toMatch(/16 MB/)
  })

  it('checks a portrait cut like the main one', () => {
    const portrait = {
      video: `${FIXTURE_VIDEO_SLUG}-portrait.0f0f0f0f.mp4`,
      poster: {
        jpg: `${FIXTURE_VIDEO_SLUG}-portrait.0f0f0f0f.jpg`,
        webp: `${FIXTURE_VIDEO_SLUG}-portrait.0f0f0f0f.webp`,
        avif: `${FIXTURE_VIDEO_SLUG}-portrait.0f0f0f0f.avif`,
      },
      captions: `${FIXTURE_VIDEO_SLUG}-portrait.0f0f0f0f.he.vtt`,
      duration: 46.9,
      width: 720,
      height: 1280,
    }
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { portrait }))).toEqual([])
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { portrait: { ...portrait, video: 'portrait.mp4' } }))[0])
      .toMatch(/^portrait\.video must be named/)

    // The cuts share the chapters, the captions and every ?t= moment.
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { portrait: { ...portrait, duration: 47.8 } }))).toEqual([])
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { portrait: { ...portrait, duration: 46.7 } }))).toEqual([
      'portrait.duration is 46.7 seconds and duration 47.3: the cuts share one timeline, so they may differ by 0.5 seconds at most',
    ])
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { portrait: { ...portrait, width: 1280, height: 720 } }))).toEqual([
      'portrait must be taller than it is wide (got 1280x720)',
    ])
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { portrait: { ...portrait, width: 720, height: 720 } }))).toEqual([
      'portrait must be taller than it is wide (got 720x720)',
    ])

    // The page gets the files and the shape; the rest is the production kit's.
    expect(video({ portrait: { ...portrait, bytes: { video: 3000000 } } }).portrait).toEqual({
      video: portrait.video,
      poster: portrait.poster,
      width: 720,
      height: 1280,
    })
    expect(video().portrait).toBeNull()
  })

  // One media query picks the 9:16 cut everywhere: the <picture> and <video>
  // sources and the hero preload (from the constant), and the frame's shape
  // (the `phone-portrait` variant, a global utility so the box is right before
  // the player's own stylesheet arrives). A drift would show one cut in the
  // other's box.
  it('picks the portrait cut with the same media query in the CSS and the markup', () => {
    const css = readFileSync(new URL('../../css/app.css', import.meta.url), 'utf8')
    const variant = css.match(/@custom-variant phone-portrait \(@media (.+?)\);/)?.[1]
    expect(variant).toBe(TEMPLATE_VIDEO_PORTRAIT_MEDIA)
    expect(TEMPLATE_VIDEO_PORTRAIT_MEDIA).toBe('(max-width: 639.98px) and (orientation: portrait)')

    const player = readFileSync(new URL('../../components/pages/templates/TemplateVideo.vue', import.meta.url), 'utf8')
    expect(player).toContain('TEMPLATE_VIDEO_PORTRAIT_MEDIA as PORTRAIT_MEDIA')
    expect(player.match(/:media="PORTRAIT_MEDIA"/g)).toHaveLength(4)
    expect(player).toContain('phone-portrait:aspect-(--template-video-portrait-ratio)!')
    expect(player).not.toMatch(/\(max-width: 639\.98px\)/)
  })

  it('shares YouTube\'s chapter rules: 3 to 5, the first at 0, each at least 10 seconds', () => {
    const chapters = (list: Array<{ start: number, title: string }>, extra = {}) => errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { chapters: list, ...extra }))
    expect(chapters([{ start: 0, title: 'פתיחה' }, { start: 20, title: 'סיום' }])).toEqual(['there are 2 chapters; there must be 3-5'])
    expect(chapters([0, 10, 20, 30, 40, 45].map((start, index) => ({ start, title: `פרק ${index + 1}` })), { duration: 80 }))
      .toContain('there are 6 chapters; there must be 3-5')
    expect(chapters([{ start: 1, title: 'פתיחה' }, { start: 15, title: 'אמצע' }, { start: 30, title: 'סיום' }]))
      .toContain('the first chapter must start at 0')
    expect(chapters([{ start: 0, title: 'פתיחה' }, { start: 6, title: 'אמצע' }, { start: 30, title: 'סיום' }]))
      .toEqual(['chapters[0] lasts 6 seconds; every chapter needs at least 10'])
    // The last chapter runs to the end of the video, and it counts too.
    expect(chapters([{ start: 0, title: 'פתיחה' }, { start: 15, title: 'אמצע' }, { start: 40, title: 'סיום' }]))
      .toEqual(['chapters[2] lasts 7.3 seconds; every chapter needs at least 10'])
    expect(chapters([{ start: 0, title: 'פתיחה' }, { start: 15, title: 'א'.repeat(29) }, { start: 30, title: 'סיום' }]))
      .toEqual(['chapters[1].title is longer than 28 characters'])
  })

  it('needs timed cues in order inside the video', () => {
    const cues = (list: unknown) => errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { cues: list }))
    expect(cues([])).toEqual(['cues must be a non-empty array'])
    expect(cues([{ start: 2, end: 1, text: 'הפוך' }])).toEqual(['cues[0] needs start < end in seconds'])
    expect(cues([{ start: 5, end: 6, text: 'שני' }, { start: 1, end: 2, text: 'ראשון' }])).toEqual(['cues[1] is out of order'])
    expect(cues([{ start: 50, end: 51, text: 'אחרי הסוף' }])).toEqual(['cues[0] starts past the end of the video'])
    expect(cues([{ start: 1, end: 2, text: ' ' }])).toEqual(['cues[0].text is required'])
  })

  it('takes youtube_id as an alias of youtubeId, and refuses two different ids', () => {
    const aliased = templateVideoFixture(FIXTURE_VIDEO_SLUG, { youtubeId: undefined, youtube_id: 'dQw4w9WgXcQ' })
    expect(validateTemplateVideo(aliased, { slug: FIXTURE_VIDEO_SLUG })).toMatchObject({ errors: [] })
    expect(normalizeTemplateVideo(aliased).youtubeId).toBe('dQw4w9WgXcQ')
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { youtubeId: 'dQw4w9WgXcQ', youtube_id: 'dQw4w9WgXcQ' }))).toEqual([])
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { youtubeId: 'dQw4w9WgXcQ', youtube_id: 'aaaaaaaaaaa' })))
      .toEqual(['youtubeId and youtube_id disagree; keep youtubeId only'])
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { youtubeId: 'https://youtu.be/dQw4w9WgXcQ' })))
      .toEqual(['youtubeId must be null or an 11-character YouTube video id'])
  })

  it('carries screenOnly, the flag of a cut with no generated scene, only when it is true', () => {
    const screenOnly = templateVideoFixture(FIXTURE_VIDEO_SLUG, { screenOnly: true })
    expect(validateTemplateVideo(screenOnly, { slug: FIXTURE_VIDEO_SLUG })).toEqual({ errors: [], warnings: [] })
    expect(normalizeTemplateVideo(screenOnly).screenOnly).toBe(true)
    expect(normalizeTemplateVideo(templateVideoFixture(FIXTURE_VIDEO_SLUG, { screenOnly: false }))).not.toHaveProperty('screenOnly')
    expect(normalizeTemplateVideo(templateVideoFixture())).not.toHaveProperty('screenOnly')
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { screenOnly: 'yes' }))).toEqual(['screenOnly must be true or false'])
  })

  it('carries posterAlt, what the poster frame shows, only when a file writes one', () => {
    const described = templateVideoFixture(FIXTURE_VIDEO_SLUG, { posterAlt: '  מתוך הסרטון:\n  שתי חתימות בטלפון  ' })
    expect(validateTemplateVideo(described, { slug: FIXTURE_VIDEO_SLUG })).toEqual({ errors: [], warnings: [] })
    expect(normalizeTemplateVideo(described).posterAlt).toBe('מתוך הסרטון: שתי חתימות בטלפון')
    expect(normalizeTemplateVideo(templateVideoFixture())).not.toHaveProperty('posterAlt')
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { posterAlt: ' ' }))).toEqual(['posterAlt must be text when present'])
    expect(errorsOf(templateVideoFixture(FIXTURE_VIDEO_SLUG, { posterAlt: 'א'.repeat(151) })))
      .toEqual(['posterAlt is 151 characters; the limit is 150'])
  })
})

describe('template media URLs', () => {
  it('resolves a basename against the object storage base', () => {
    expect(templateMediaUrl(`${base}.mp4`, { baseUrl: MEDIA_BASE })).toBe(`${MEDIA_BASE}${base}.mp4`)
    expect(templateMediaUrl(`${base}.mp4`, { baseUrl: MEDIA_BASE.replace(/\/$/, '') })).toBe(`${MEDIA_BASE}${base}.mp4`)
    // The object storage base wins over the CDN of the public folder.
    expect(templateMediaUrl(`${base}.jpg`, { baseUrl: MEDIA_BASE, cdnURL: 'https://cdn.example.test' })).toBe(`${MEDIA_BASE}${base}.jpg`)
  })

  it('falls back to the public folder, moved to the asset CDN like every bound public media path', () => {
    expect(templateMediaUrl(`${base}.mp4`)).toBe(`${TEMPLATE_MEDIA_DIR}/${base}.mp4`)
    expect(templateMediaUrl(`${base}.mp4`, { cdnURL: 'https://cdn.example.test/' })).toBe(`https://cdn.example.test${TEMPLATE_MEDIA_DIR}/${base}.mp4`)
    expect(templateMediaUrl(`${base}.mp4`, { baseUrl: 'not a url' })).toBe(`${TEMPLATE_MEDIA_DIR}/${base}.mp4`)
  })

  it('refuses anything but a bare media file name, and a base with a query', () => {
    for (const value of ['../secret.mp4', '/video/x.mp4', 'https://evil.example/x.mp4', 'x.mp4?a=1', 'X.mp4', 'x.exe', '', null]) {
      expect(isTemplateMediaBasename(value), String(value)).toBe(false)
      expect(templateMediaUrl(value, { baseUrl: MEDIA_BASE }), String(value)).toBeNull()
    }
    expect(normalizeTemplateMediaBase('https://assets.example/media/?v=1')).toBe('')
    expect(normalizeTemplateMediaBase('ftp://assets.example/media/')).toBe('')
    expect(normalizeTemplateMediaBase(' https://assets.example/media ')).toBe('https://assets.example/media/')
  })

  it('serves captions from the page origin in both modes', () => {
    expect(templateCaptionsPath(`${base}.he.vtt`)).toBe(`/video/templates/${base}.he.vtt`)
    expect(templateCaptionsPath(`${base}.mp4`)).toBeNull()
  })

  it('makes every URL absolute for structured data and the sitemap', () => {
    expect(absoluteTemplateMediaUrl(`${base}.jpg`, { baseUrl: MEDIA_BASE, origin: ORIGIN })).toBe(`${MEDIA_BASE}${base}.jpg`)
    expect(absoluteTemplateMediaUrl(`${base}.jpg`, { origin: `${ORIGIN}/` })).toBe(`${ORIGIN}/video/templates/${base}.jpg`)
    expect(absoluteTemplateMediaUrl(`${base}.jpg`, {})).toBeNull()
  })

  it('reads both settings from the runtime config, with object storage as the default', () => {
    expect(DEFAULT_TEMPLATE_MEDIA_BASE_URL).toBe('https://assets.formy.co.il/media/templates/')
    expect(templateMediaConfig({ public: { templateMedia: { baseUrl: MEDIA_BASE } }, app: { cdnURL: 'https://cdn.example.test' } }))
      .toEqual({ baseUrl: MEDIA_BASE, cdnURL: 'https://cdn.example.test' })
    expect(templateMediaConfig({})).toEqual({ baseUrl: DEFAULT_TEMPLATE_MEDIA_BASE_URL, cdnURL: '' })
    expect(templateMediaConfig({ public: { templateMedia: { baseUrl: null } } }).baseUrl).toBe(DEFAULT_TEMPLATE_MEDIA_BASE_URL)
    expect(templateMediaConfig({ public: { templateMedia: { baseUrl: TEMPLATE_MEDIA_PUBLIC_FOLDER } } }).baseUrl).toBe('')
    expect(templateMediaConfig({ public: { templateMedia: { baseUrl: 'not a url' } } }).baseUrl).toBe(DEFAULT_TEMPLATE_MEDIA_BASE_URL)
  })

  it('reads the empty value a production build stores for an unset base as the media bucket', () => {
    // Nitro's provideFallbackValues writes '' for every null runtime config
    // default, so the built config cannot tell unset from empty. Reading ''
    // as the public folder pointed every page at files production never ships.
    expect(templateMediaBase('')).toBe(DEFAULT_TEMPLATE_MEDIA_BASE_URL)
    expect(templateMediaBase('  ')).toBe(DEFAULT_TEMPLATE_MEDIA_BASE_URL)
    expect(templateMediaUrl(`${base}.mp4`, templateMediaConfig({ public: { templateMedia: { baseUrl: '' } } })))
      .toBe(`${DEFAULT_TEMPLATE_MEDIA_BASE_URL}${base}.mp4`)
  })

  it('keeps the bare media directory out of the runtime config that every page serializes', async () => {
    const previous = process.env.NUXT_PUBLIC_TEMPLATE_MEDIA_BASE_URL
    delete process.env.NUXT_PUBLIC_TEMPLATE_MEDIA_BASE_URL
    vi.resetModules()
    try {
      const { default: runtimeConfig } = await import('~/runtimeConfig.js')
      expect(runtimeConfig.public.templateMedia).toEqual({ baseUrl: null })
      expect(JSON.stringify(runtimeConfig.public)).not.toContain('/media/templates')
      expect(templateMediaConfig(runtimeConfig).baseUrl).toBe(DEFAULT_TEMPLATE_MEDIA_BASE_URL)
    } finally {
      if (previous !== undefined) process.env.NUXT_PUBLIC_TEMPLATE_MEDIA_BASE_URL = previous
      vi.resetModules()
    }
  })
})

describe('template video structured data', () => {
  const build = (extra: Record<string, unknown> = {}, options: Record<string, unknown> = {}) => buildTemplateVideoObject(video(extra), {
    canonicalUrl: CANONICAL,
    origin: ORIGIN,
    baseUrl: MEDIA_BASE,
    ...options,
  }) as Record<string, any>

  it('has every property Google requires, and the recommended ones', () => {
    const object = build()
    // Required: name, thumbnailUrl, uploadDate; contentUrl or embedUrl.
    expect(object.name).toBe(templateVideoFixture().title)
    expect(object.thumbnailUrl).toEqual([`${MEDIA_BASE}${base}.jpg`, `${MEDIA_BASE}${base}.webp`, `${MEDIA_BASE}${base}.avif`])
    expect(object.uploadDate).toBe('2026-10-06T00:00:00+03:00')
    expect(object.contentUrl).toBe(`${MEDIA_BASE}${base}.mp4`)
    // Recommended. The description ends with what the page says next to the
    // player: a synthetic voice and generated scenes (plan item #6).
    expect(object.description).toBe(withVideoAiDisclosure(templateVideoFixture().description))
    expect(object.description.endsWith(VIDEO_AI_DISCLOSURE)).toBe(true)
    expect(object.digitalSourceType).toBe('https://schema.org/CompositeSyntheticDigitalSource')
    expect(object.duration).toBe('PT47S')
    expect(object).toMatchObject({
      '@type': 'VideoObject',
      '@id': `${CANONICAL}#video`,
      url: CANONICAL,
      inLanguage: 'he-IL',
      isFamilyFriendly: true,
      publisher: { '@id': `${ORIGIN}/#organization` },
    })
    expect(object.transcript).toBe(templateVideoTranscript(video()))
  })

  it('says only the voice is generated in a screen-only cut, which is still a composite', () => {
    const object = build({ screenOnly: true })
    expect(object.description).toBe(withVideoAiDisclosure(templateVideoFixture().description, SCREEN_ONLY_VIDEO_AI_DISCLOSURE))
    expect(object.description).not.toMatch(/סצנות|האנשים/)
    expect(object.digitalSourceType).toBe('https://schema.org/CompositeSyntheticDigitalSource')
  })

  it('names a YouTube player and the YouTube page only when the clip is on YouTube', () => {
    const local = build()
    expect(local).not.toHaveProperty('embedUrl')
    expect(local).not.toHaveProperty('sameAs')
    const onYoutube = build({ youtubeId: 'dQw4w9WgXcQ' })
    expect(onYoutube.embedUrl).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ')
    expect(onYoutube.sameAs).toEqual(['https://www.youtube.com/watch?v=dQw4w9WgXcQ'])
    expect(templateVideoYoutube('not-an-id')).toBeNull()
  })

  it('marks every chapter as a key moment on the page\'s own URL', () => {
    const object = build()
    expect(object.hasPart).toEqual([
      { '@type': 'Clip', name: 'פתיחה', startOffset: 0, endOffset: 12, url: `${CANONICAL}?t=0` },
      { '@type': 'Clip', name: 'ממלאים את הפרטים', startOffset: 12, endOffset: 30, url: `${CANONICAL}?t=12` },
      { '@type': 'Clip', name: 'חותמים ושולחים', startOffset: 30, endOffset: 48, url: `${CANONICAL}?t=30` },
    ])
    for (const clip of object.hasPart) {
      // Required for a Clip: name, startOffset, url.
      expect(clip.name).toBeTruthy()
      expect(Number.isInteger(clip.startOffset)).toBe(true)
      expect(clip.url.startsWith(`${CANONICAL}?t=`)).toBe(true)
      expect(clip.endOffset).toBeGreaterThan(clip.startOffset)
    }
    expect(object.potentialAction).toEqual({
      '@type': 'SeekToAction',
      target: `${CANONICAL}?t={seek_to_second_number}`,
      'startOffset-input': 'required name=seek_to_second_number',
    })
  })

  it('leaves key moments out of a clip shorter than Google shows them for', () => {
    const short = build({
      duration: 29,
      chapters: [{ start: 0, title: 'פתיחה' }, { start: 10, title: 'אמצע' }, { start: 19, title: 'סיום' }],
      cues: [{ start: 0.3, end: 4, text: 'קצר.' }],
    })
    expect(MIN_CLIP_SECONDS).toBe(30)
    expect(short).not.toHaveProperty('hasPart')
    expect(short).not.toHaveProperty('potentialAction')
    expect(templateVideoClips(video(), '')).toEqual([])
  })

  it('builds nothing it cannot complete', () => {
    expect(buildTemplateVideoObject(video(), { canonicalUrl: '' })).toBeNull()
    expect(buildTemplateVideoObject(null, { canonicalUrl: CANONICAL })).toBeNull()
    // Public-folder mode needs the origin to make the thumbnail absolute.
    expect(buildTemplateVideoObject(video(), { canonicalUrl: CANONICAL })).toBeNull()
    expect(buildTemplateVideoObject(video(), { canonicalUrl: CANONICAL, origin: ORIGIN })).toMatchObject({
      thumbnailUrl: [`${ORIGIN}/video/templates/${base}.jpg`, `${ORIGIN}/video/templates/${base}.webp`, `${ORIGIN}/video/templates/${base}.avif`],
      contentUrl: `${ORIGIN}/video/templates/${base}.mp4`,
    })
  })

  it('joins the narration into the transcript, grouped by chapter on the page', () => {
    expect(templateVideoTranscript(video())).toBe('כך ממלאים את התבנית מהנייד. פותחים את הקישור ומתחילים. ממלאים שם, תאריך ופרטי קשר. חותמים באצבע ושולחים.')
    expect(templateVideoTranscriptSections(video())).toEqual([
      { title: 'פתיחה', start: 0, text: 'כך ממלאים את התבנית מהנייד. פותחים את הקישור ומתחילים.' },
      { title: 'ממלאים את הפרטים', start: 12.4, text: 'ממלאים שם, תאריך ופרטי קשר.' },
      { title: 'חותמים ושולחים', start: 30.2, text: 'חותמים באצבע ושולחים.' },
    ])
    expect(templateVideoChapters(video()).map(chapter => chapter.end)).toEqual([12.4, 30.2, 47.3])
  })
})

describe('template video sitemap entry', () => {
  it('describes the same files as the page, with absolute URLs', () => {
    expect(buildTemplateVideoSitemapEntry(video(), { origin: ORIGIN, baseUrl: MEDIA_BASE })).toEqual({
      title: templateVideoFixture().title,
      thumbnail_loc: `${MEDIA_BASE}${base}.jpg`,
      description: withVideoAiDisclosure(templateVideoFixture().description),
      content_loc: `${MEDIA_BASE}${base}.mp4`,
      duration: 47,
      publication_date: '2026-10-06T00:00:00+03:00',
      family_friendly: 'yes',
      requires_subscription: 'no',
      live: 'no',
    })
  })

  it('ends a screen-only cut\'s description with its own disclosure', () => {
    expect(buildTemplateVideoSitemapEntry(video({ screenOnly: true }), { origin: ORIGIN, baseUrl: MEDIA_BASE }))
      .toMatchObject({ description: withVideoAiDisclosure(templateVideoFixture().description, SCREEN_ONLY_VIDEO_AI_DISCLOSURE) })
  })

  it('adds the YouTube player only when the clip is on YouTube', () => {
    expect(buildTemplateVideoSitemapEntry(video({ youtubeId: 'dQw4w9WgXcQ' }), { origin: ORIGIN, baseUrl: MEDIA_BASE }))
      .toMatchObject({ player_loc: 'https://www.youtube.com/embed/dQw4w9WgXcQ' })
    expect(buildTemplateVideoSitemapEntry(video(), { origin: ORIGIN, baseUrl: MEDIA_BASE })).not.toHaveProperty('player_loc')
  })
})

describe('media time helpers', () => {
  it('formats durations for machines and people', () => {
    expect(isoDuration(47.3)).toBe('PT47S')
    expect(isoDuration(75)).toBe('PT1M15S')
    expect(isoDuration(120)).toBe('PT2M')
    expect(clockTime(47.9)).toBe('0:47')
    expect(clockTime(75)).toBe('1:15')
    expect(durationLabel(47.3)).toBe('47 שניות')
    expect(durationLabel(60)).toBe('דקה')
    expect(durationLabel(135)).toBe('2 דקות ו-15 שניות')
  })

  it('reads the ?t= deep link that key moments point to', () => {
    expect(parseSeekSeconds('12')).toBe(12)
    expect(parseSeekSeconds('12s')).toBe(12)
    expect(parseSeekSeconds('12.5')).toBe(12.5)
    expect(parseSeekSeconds(['30', '40'])).toBe(30)
    expect(parseSeekSeconds('48', 47.3)).toBeNull()
    for (const value of ['', '-1', '1e3', '1:20', 'abc', undefined, null]) expect(parseSeekSeconds(value), String(value)).toBeNull()
  })

  it('dates a publication at midnight in Israel with the offset in force that day', () => {
    expect(israelMidnightIso('2026-10-21')).toBe('2026-10-21T00:00:00+03:00')
    // Summer time ends on the last Sunday of October: 2026-10-25.
    expect(israelMidnightIso('2026-10-25')).toBe('2026-10-25T00:00:00+03:00')
    expect(israelMidnightIso('2026-10-26')).toBe('2026-10-26T00:00:00+02:00')
    expect(israelMidnightIso('2027-01-15')).toBe('2027-01-15T00:00:00+02:00')
    // It starts on the Friday before the last Sunday of March: 2027-03-26.
    expect(israelMidnightIso('2027-03-26')).toBe('2027-03-26T00:00:00+02:00')
    expect(israelMidnightIso('2027-03-27')).toBe('2027-03-27T00:00:00+03:00')
    expect(israelMidnightIso('2026-02-30')).toBeNull()
    expect(israelMidnightIso('21/10/2026')).toBeNull()
  })

  it('agrees with the time-zone database when the runtime has none', () => {
    for (const date of ['2026-03-26', '2026-03-27', '2026-10-24', '2026-10-25', '2026-10-26', '2027-03-25', '2027-03-26', '2027-03-27', '2027-10-31', '2027-11-01']) {
      const [year, month, day] = date.split('-').map(Number)
      expect(israelOffsetByRule(year, month, day), date).toBe(israelMidnightIso(date)!.slice(-6))
    }
  })
})
