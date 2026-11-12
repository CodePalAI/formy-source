import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { helpArticles } from '~/data/help/catalog.js'
import { blogPosts } from '~/data/seo/blog-posts.js'
import { ownTemplateContentHe } from '../support/template-content.js'
import { HOW_TO_VIDEO_TOPICS, MIN_CLIP_SECONDS, buildVideoObject, chapterSpans, clockTime, durationLabel, getHowToVideo, howToVideos, isoDuration, transcriptCues } from '~/data/seo/how-to-videos'
import { howToVideoCatalog } from '~/data/seo/how-to-videos.catalog.js'
import timeline from '~/data/seo/how-to-videos.timeline.json'
import { resolvePublicAssetUrl } from '~/lib/public-asset-url'
import { hebrewMonthLabel } from '~/lib/seo/content-provenance-note.js'
import { israelCalendarDay } from '~/lib/video/media-time.js'
import { howToVideoSitemapSource, resolveSitemapVideo } from '~/lib/seo/video-sitemap.js'
import { toVtt } from '~/scripts/how-to-videos/recorder.mjs'
import { scenes } from '~/scripts/how-to-videos/scenes.mjs'
import { youtubeChapters, youtubeDescription } from '~/scripts/how-to-videos/youtube.mjs'
import { videoAiDisclosure, withVideoAiDisclosure } from '~/lib/seo/ai-media.js'
import { VIDEO_LONG_SECONDS } from '~/lib/backoffice/whatsapp-welcome.js'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix.js'
import { minimumTierForGate } from '~/lib/seo/capability-directory.js'
import { SIGNING_PARTICIPANT_SAVE_LIMIT } from '~/data/seo/capability-directory.js'
import { REMOVED_PORTRAIT_CUTS, RETIRED_PORTRAIT_CUTS } from '../support/retired-portrait-cuts'

// Growth board #43: real Hebrew how-to recordings, served from the
// repository and described by one catalog. These checks keep the files, the
// captions, the transcript and the structured data describing the same clip.
// https://developers.google.com/search/docs/appearance/structured-data/video

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const publicFile = (path: string) => resolve(clientRoot, 'public', path.replace(/^\//, ''))
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const migrationsDir = resolve(clientRoot, '../api/database/migrations')

describe('how-to video catalog', () => {
  it('publishes eleven clips, each with a recorded timeline and a scene that produced it', () => {
    expect(howToVideos).toHaveLength(11)
    expect(Object.keys(timeline).sort()).toEqual(howToVideoCatalog.map((video) => video.slug).sort())
    expect(new Set(howToVideos.map((video) => video.slug)).size).toBe(11)
    for (const video of howToVideoCatalog) {
      const scene = scenes.find((entry) => entry.slug === video.slug)
      expect(scene, video.slug).toBeDefined()
      // The title card in the clip, the page H1 and the YouTube title agree.
      expect(scene!.title, video.slug).toBe(video.title)
    }
  })

  it('starts with the AI onboarding video, the one clip featured above the topics', () => {
    expect(howToVideos[0].slug).toBe('create-form-with-ai')
    expect(howToVideos.filter((video) => video.featured).map((video) => video.slug)).toEqual(['create-form-with-ai'])
  })

  it('keeps the onboarding clip to the minute the create screen promises', () => {
    const { duration } = getHowToVideo('create-form-with-ai')!
    // "סרטון של דקה" (forms.create.video.*), and the welcome message sends
    // the same clip, which the backoffice flags past VIDEO_LONG_SECONDS.
    expect(duration).toBeLessThanOrEqual(60)
    expect(duration).toBeLessThanOrEqual(VIDEO_LONG_SECONDS)
  })

  it('groups every clip under a known topic', () => {
    const topics = new Set(HOW_TO_VIDEO_TOPICS.map((topic) => topic.id))
    for (const video of howToVideos) expect(topics.has(video.topic), video.slug).toBe(true)
  })

  it('serves the clip, poster and captions from the repository within a size budget', () => {
    for (const video of howToVideos) {
      for (const path of [video.video, video.poster, video.captions]) {
        expect(existsSync(publicFile(path)), path).toBe(true)
      }
      // The narrated clips live in git and on the asset CDN; keep each one small.
      expect(statSync(publicFile(video.video)).size, video.video).toBeLessThan(7_000_000)
      expect(statSync(publicFile(video.poster)).size, video.poster).toBeLessThan(250_000)
    }
  })

  it('links each clip to its public upload on the Formy YouTube channel', () => {
    const ids = howToVideos.map((video) => video.youtubeId)
    expect(new Set(ids).size).toBe(howToVideos.length)
    for (const video of howToVideos) {
      // An upload still waiting for its id holds a TODO_YT_ID_ placeholder,
      // which must never ship.
      expect(video.youtubeId, video.slug).not.toMatch(/^TODO/)
      expect(video.youtubeId, video.slug).toMatch(/^[\w-]{11}$/)
      expect(video.youtubeUrl).toBe(`https://www.youtube.com/watch?v=${video.youtubeId}`)
    }
  })

  it('keeps no clip, poster or captions file that the catalog does not serve', () => {
    // The WhatsApp welcome sends the vertical cut of a clip, named
    // {slug}-portrait.{version}.*, which the site pages never load.
    const served = new Set(howToVideos.flatMap((video) => [video.video, video.poster, video.captions].map((path) => path.split('/').pop())))
    const portraitSlugs = new Set<string>()
    const currentCuts = new Map<string, Set<string>>()
    for (const name of readdirSync(publicFile('/video/how-to'))) {
      const portrait = name.match(/^(([a-z0-9-]+)-portrait\.[0-9a-f]{8})\.(mp4|jpg|he\.vtt)$/)
      if (portrait) {
        const [, cut, slug, extension] = portrait
        expect(howToVideos.some((video) => video.slug === slug), name).toBe(true)
        portraitSlugs.add(slug)
        if (!RETIRED_PORTRAIT_CUTS.includes(cut)) currentCuts.set(slug, (currentCuts.get(slug) ?? new Set()).add(cut))
        // Meta fetches WhatsApp media up to 16 MB.
        if (extension === 'mp4') expect(statSync(publicFile(`/video/how-to/${name}`)).size, name).toBeLessThan(16_000_000)
        continue
      }
      expect(served.has(name), name).toBe(true)
    }
    expect(portraitSlugs.size).toBeGreaterThan(0)
    // One vertical cut per clip, besides a retired one kept for a release.
    for (const [slug, cuts] of currentCuts) expect([...cuts], slug).toHaveLength(1)
    for (const cut of RETIRED_PORTRAIT_CUTS) {
      for (const extension of ['mp4', 'jpg']) expect(existsSync(publicFile(`/video/how-to/${cut}.${extension}`)), cut).toBe(true)
    }
  })

  it('serves every file the WhatsApp welcome rules are moved to, until a later move takes them off it', () => {
    // api/ cannot see client/public inside its container, so the check lives here.
    const served = (basename: string) => ['mp4', 'jpg'].every((extension) => existsSync(publicFile(`/video/how-to/${basename}.${extension}`)))
    const files = readdirSync(migrationsDir).filter((name) => /_point_[a-z_]*whatsapp_welcome_[a-z_]+\.php$/.test(name)).sort()
    // Each migration's moves as [from, to] basenames under /video/how-to/: a
    // map of them, or a default-rule move that names its cut, then the new one.
    const moves = files.map((file) => {
      const source = readFileSync(resolve(migrationsDir, file), 'utf8')
      const pairs = [...source.matchAll(/'([a-z0-9-]+\.[0-9a-f]{8})' => '([a-z0-9-]+\.[0-9a-f]{8})'/g)].map((match) => [match[1], match[2]])
      if (pairs.length) return pairs
      const cuts = [...new Set([...source.matchAll(/'\/video\/how-to\/([a-z0-9-]+\.[0-9a-f]{8})\.(?:mp4|jpg)'/g)].map((match) => match[1]))]
      expect(cuts, file).toHaveLength(2)
      return [cuts]
    })
    expect(files).toEqual([
      '2026_10_13_150000_point_whatsapp_welcome_rules_at_revamped_videos.php',
      '2026_10_18_120000_point_default_whatsapp_welcome_at_ai_onboarding_video.php',
      '2026_10_18_220000_point_default_whatsapp_welcome_at_screen_only_ai_onboarding_video.php',
      '2026_10_19_170000_point_whatsapp_welcome_rules_at_screen_only_how_to_videos.php',
    ])
    for (const [index, pairs] of moves.entries()) {
      const movedOn = new Set(moves.slice(index + 1).flat().map(([from]) => from))
      for (const [, to] of pairs) {
        if (movedOn.has(to)) continue
        // A rule the migrations leave on a cut sends it now.
        expect(REMOVED_PORTRAIT_CUTS, `${files[index]}: ${to}`).not.toContain(to)
        expect(served(to), `${files[index]}: ${to}`).toBe(true)
      }
    }

    // The latest move: every replaced cut of the ten how-to videos, to the
    // screen-only cut of the same video in the same orientation.
    const latest = moves.at(-1)!
    expect(latest).toHaveLength(16)
    const stem = (basename: string) => basename.replace(/\.[0-9a-f]{8}$/, '')
    for (const [from, to] of latest) {
      expect(stem(to), from).toBe(stem(from))
      // A replaced cut is gone, unless it is a vertical cut a welcome may
      // still name, which stays for a release.
      expect(served(from), from).toBe(RETIRED_PORTRAIT_CUTS.includes(from))
    }
    // Its vertical cuts stayed for the release after it, and are removed.
    expect(latest.filter(([from]) => from.includes('-portrait.')).map(([from]) => from).sort()).toEqual([...REMOVED_PORTRAIT_CUTS].sort())
    const targets = latest.map(([, to]) => to)
    for (const video of howToVideos.filter((entry) => entry.slug !== 'create-form-with-ai')) {
      expect(targets, video.slug).toContain(video.video.split('/').at(-1)!.replace(/\.mp4$/, ''))
    }
  })

  it('keeps a removed vertical cut out of public/, the catalog and the client\'s test fixtures', () => {
    const naming = (text: string) => REMOVED_PORTRAIT_CUTS.filter((cut) => text.includes(cut))
    // Paths relative to the client, so a failure names the file.
    const files = (dir: string): string[] => readdirSync(resolve(clientRoot, dir), { withFileTypes: true })
      .filter((entry) => entry.name !== 'node_modules')
      .flatMap((entry) => (entry.isDirectory() ? files(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`]))

    // Not its clip, poster or captions, nor any copy of them.
    expect(files('public').filter((path) => naming(path).length)).toEqual([])
    // Not the catalog, nor the watch pages, structured data and video sitemap
    // built from it.
    expect(naming(JSON.stringify([howToVideoCatalog, timeline, howToVideos]))).toEqual([])
    // A fixture that models a welcome rule or its preview names a cut a rule
    // sends now. The API's migration tests keep the old names as history.
    const fixtures = files('test').filter((path) => /\.(?:[cm]?[jt]s|json|vue)$/.test(path) && path !== 'test/support/retired-portrait-cuts.ts')
    expect(fixtures.filter((path) => naming(read(path)).length)).toEqual([])
  })

  it('ships captions that are exactly the recorded narration', () => {
    for (const video of howToVideos) {
      expect(readFileSync(publicFile(video.captions), 'utf8'), video.slug).toBe(toVtt(video.cues))
    }
  })

  it('keeps captions and chapters inside the clip and in order', () => {
    for (const video of howToVideos) {
      expect(video.duration, video.slug).toBeGreaterThan(15)
      expect(video.duration, video.slug).toBeLessThan(120)
      expect(video.chapters[0]?.start, video.slug).toBe(0)
      let previous = -1
      for (const chapter of video.chapters) {
        expect(chapter.start, video.slug).toBeGreaterThan(previous)
        expect(chapter.start, video.slug).toBeLessThan(video.duration)
        previous = chapter.start
      }
      for (const cue of video.cues) {
        expect(cue.end, video.slug).toBeGreaterThan(cue.start)
        expect(cue.end, video.slug).toBeLessThanOrEqual(video.duration + 0.05)
        expect(cue.text.trim().length, video.slug).toBeGreaterThan(0)
      }
    }
  })

  it('dates every clip by its publication, never by the page', () => {
    for (const video of howToVideos) {
      expect(video.uploadDate, video.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(Date.parse(video.uploadDate), video.slug).toBeLessThanOrEqual(Date.now())
    }
  })

  it('records when every clip was recorded, and never publishes a clip before its recording', () => {
    for (const video of howToVideos) {
      // An ISO 8601 timestamp with a zone, in the past.
      expect(video.recordedAt, video.slug).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/)
      expect(Date.parse(video.recordedAt), video.slug).toBeLessThanOrEqual(Date.now())
      const recordedDay = israelCalendarDay(video.recordedAt)!
      expect(recordedDay, video.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(video.recordedMonth, video.slug).toBe(recordedDay.slice(0, 7))
      // uploadDate is a day in Israel; the recording is compared on the same calendar.
      expect(video.uploadDate >= recordedDay, `${video.slug}: uploaded ${video.uploadDate}, recorded ${recordedDay}`).toBe(true)
    }
  })

  it('reads the recording day on Israel\'s calendar, whatever the process time zone', () => {
    expect(israelCalendarDay('2026-10-13T14:43:33.668Z')).toBe('2026-10-13')
    // 22:30 UTC is already the next day in Israel: 01:30 in summer, 00:30 in winter.
    expect(israelCalendarDay('2026-10-13T22:30:00Z')).toBe('2026-10-14')
    expect(israelCalendarDay('2026-12-31T22:30:00Z')).toBe('2027-01-01')
    expect(israelCalendarDay('2026-12-31T21:30:00Z')).toBe('2026-12-31')
    expect(israelCalendarDay('2026-10-14T00:30:00+03:00')).toBe('2026-10-14')
    for (const bad of [null, '', '2026-10-13', '2026-10-13 14:43:33', 'yesterday']) expect(israelCalendarDay(bad as any)).toBeNull()
    expect(hebrewMonthLabel('2026-10')).toBe('אוקטובר 2026')
    expect(hebrewMonthLabel('2027-01')).toBe('ינואר 2027')
    for (const bad of [null, '', '2026-13', '2026-00', '2026-10-13', 'October 2026']) expect(hebrewMonthLabel(bad as any)).toBe('')
  })

  it('links only to pages that exist', () => {
    const templateSlugs = new Set(Object.keys(ownTemplateContentHe))
    const blogSlugs = new Set(blogPosts.map((post) => post.slug))
    const helpSlugs = new Set(helpArticles.map((article) => article.slug))
    for (const video of howToVideos) {
      const detailLinks = video.details.paragraphs.flatMap((paragraph) => (paragraph.link ? [paragraph.link] : []))
      for (const link of [...video.related, ...detailLinks]) {
        const route = link.to.replace(/^\//, '')
        let exists
        if (route.startsWith('templates/')) exists = templateSlugs.has(route.slice('templates/'.length))
        else if (route.startsWith('blog/')) exists = blogSlugs.has(route.slice('blog/'.length))
        else if (route.startsWith('help/')) exists = helpSlugs.has(route.slice('help/'.length))
        else exists = [`pages/${route}.vue`, `pages/${route}/index.vue`].some((file) => existsSync(resolve(clientRoot, file)))
        expect(exists, `${video.slug} -> ${link.to}`).toBe(true)
      }
    }
  })

  it('says only what the product does (positioning-and-claims.md)', () => {
    const copy = howToVideos.flatMap((video) => [video.title, video.description, ...video.cues.map((cue) => cue.text)])
      .concat(howToVideos.flatMap((video) => [video.details.heading, ...video.details.paragraphs.flatMap((paragraph) => [paragraph.text, paragraph.link?.label ?? ''])]))
      .concat(scenes.flatMap((scene) => [scene.subtitle, scene.closing.title, scene.closing.subtitle, scene.closing.cue]))
    for (const text of copy) {
      expect(text).not.toMatch(/מאושרת|eIDAS|קביל|SMS|Formy (שולחת|תשלח)|נשלח(ת)? בוואטסאפ על ידי|בחינם|חינם להתחלה|ללא כרטיס/)
    }
  })

  // The text a watch page adds to its clip (audit 2026-11-02: the family was
  // a templated series, half of each page's lines shared with its siblings).
  // Every clip answers its own question, and no sentence repeats on a sibling.
  it('gives every watch page a question and an answer of its own', () => {
    const headings = howToVideos.map((video) => video.details.heading)
    expect(new Set(headings).size).toBe(howToVideos.length)
    const sentences = new Map<string, string[]>()
    for (const video of howToVideos) {
      expect(video.details.heading, video.slug).toMatch(/\?$/)
      expect(video.details.paragraphs.length, video.slug).toBeGreaterThanOrEqual(2)
      expect(video.details.paragraphs.length, video.slug).toBeLessThanOrEqual(4)
      for (const { text, link } of video.details.paragraphs) {
        // A paragraph's link sits where its `{link}` is, and only there.
        expect(text.split('{link}').length - 1, `${video.slug}: ${text}`).toBe(link ? 1 : 0)
        if (link) expect(link.label.trim().length, video.slug).toBeGreaterThan(8)
        for (const sentence of text.split(/(?<=[.?!:])\s+/)) {
          sentences.set(sentence, [...(sentences.get(sentence) ?? []), video.slug])
        }
      }
    }
    expect([...sentences].filter(([, slugs]) => slugs.length > 1)).toEqual([])
  })

  it('states the plan limits and gates the plan matrix sets', () => {
    const tiers = FALLBACK_PLAN_MATRIX.tiers as Record<string, { limits: Record<string, any> }>
    const count = (value: number) => value.toLocaleString('en-US')
    const answer = (slug: string) => getHowToVideo(slug)!.details.paragraphs.map((paragraph) => paragraph.text).join(' ')
    const ladder = (key: string) => ({
      free: count(tiers.free.limits[key]),
      lite: count(tiers.lite.limits[key]),
      basic: count(tiers.basic.limits[key]),
      pro: tiers.pro.limits[key] === null ? null : count(tiers.pro.limits[key]),
      unlimited: tiers.enterprise.limits[key],
    })

    const ai = ladder('ai_generations_per_month')
    expect(answer('create-form-with-ai')).toContain(`במסלול החינמי יש ${ai.free} בקשות AI בחודש, בלייט ${ai.lite}, בבייסיק ${ai.basic} ובפרו ${ai.pro}`)
    expect(ai.unlimited).toBeNull()

    const signed = ladder('signed_submissions_limit')
    expect(tiers.free.limits.signed_submissions_window).toBe('month')
    expect(tiers.lite.limits.signed_submissions_window).toBe('period')
    expect(answer('digital-health-declaration')).toContain(`במסלול החינמי אפשר לאסוף ${signed.free} מסמכים חתומים בכל חודש קלנדרי. בלייט ${signed.lite}, בבייסיק ${signed.basic} ובפרו ${signed.pro}`)
    expect(signed.unlimited).toBeNull()

    const steps = ladder('max_signing_steps')
    expect(answer('signing-round-rental-agreement')).toContain(`עד ${steps.free} משתתפים מלבד ממלא הטופס במסלול החינמי, עד ${steps.lite} בלייט ועד ${steps.basic} בבייסיק`)
    expect([steps.pro, steps.unlimited]).toEqual([null, null])
    expect(answer('signing-round-rental-agreement')).toContain(`${SIGNING_PARTICIPANT_SAVE_LIMIT} משתתפים לכל היותר`)

    expect(answer('registration-form-from-scratch')).toContain(`עד ${tiers.free.limits.fields_per_form} שאלות`)
    expect(tiers.lite.limits.fields_per_form).toBeNull()
    for (const tier of Object.values(tiers)) expect([tier.limits.forms, tier.limits.submissions_per_month]).toEqual([null, null])

    // "מלייט ומעלה" and "מבייסיק ומעלה", where each page says so.
    const gates: Array<[string, string, string]> = [
      ['form-with-signature-from-template', 'file_upload', 'lite'],
      ['send-form-for-signature-whatsapp', 'bulk_send', 'lite'],
      ['email-notification-new-response', 'email_advanced_recipients', 'lite'],
      ['digital-health-declaration', 'protected_questionnaire', 'basic'],
    ]
    for (const [slug, feature, tier] of gates) {
      expect(minimumTierForGate({ feature }), feature).toBe(tier)
      expect(answer(slug), slug).toContain(tier === 'lite' ? 'מלייט ומעלה' : 'מבייסיק ומעלה')
    }
  })
})

describe('how-to video structured data', () => {
  const origin = 'https://formy.co.il'

  it('describes each clip with the required and recommended VideoObject properties', () => {
    for (const video of howToVideos) {
      const object = buildVideoObject(video, origin)
      expect(object['@type']).toBe('VideoObject')
      expect(object['@id']).toBe(`${origin}/videos/${video.slug}#video`)
      expect(object.name).toBe(video.title)
      expect(object.description.length).toBeGreaterThan(40)
      // The page says it next to the player too: a synthetic voice, and
      // generated opening and closing scenes unless the cut is screen-only
      // (plan item #6).
      expect(object.description).toBe(withVideoAiDisclosure(video.description, videoAiDisclosure(video)))
      expect(object.digitalSourceType).toBe('https://schema.org/CompositeSyntheticDigitalSource')
      expect(object.thumbnailUrl).toEqual([`${origin}${video.poster}`])
      expect(object.uploadDate).toBe(`${video.uploadDate}T00:00:00+03:00`)
      expect(object.contentUrl).toBe(`${origin}${video.video}`)
      expect(object.duration).toBe(isoDuration(video.duration))
      expect(object.inLanguage).toBe('he-IL')
      // embedUrl must be a player, never the page the clip lives on, and the
      // one the video sitemap names (player_loc).
      expect(object.embedUrl).toBe(`https://www.youtube.com/embed/${video.youtubeId}`)
      expect(object.embedUrl).toBe(resolveSitemapVideo(howToVideoSitemapSource(video), { origin })?.player_loc)
      expect(object.sameAs).toEqual([`https://www.youtube.com/watch?v=${video.youtubeId}`])
    }
  })

  it('names the same thumbnail and file the player loads from the asset CDN', () => {
    const cdnURL = 'https://assets.formy.co.il/br'
    for (const video of howToVideos) {
      const object = buildVideoObject(video, origin, { cdnURL })
      expect(object.thumbnailUrl).toEqual([resolvePublicAssetUrl(video.poster, cdnURL)])
      expect(object.contentUrl).toBe(resolvePublicAssetUrl(video.video, cdnURL))
      expect(object.url).toBe(`${origin}/videos/${video.slug}`)
    }
  })

  it('versions every file name so a new recording never hides behind the immutable CDN cache', () => {
    for (const video of howToVideos) {
      const version = timeline[video.slug as keyof typeof timeline].version
      expect(version, video.slug).toMatch(/^[0-9a-f]{8}$/)
      for (const path of [video.video, video.poster, video.captions]) expect(path).toContain(`${video.slug}.${version}.`)
    }
  })

  it('marks key moments only on the watch page and only where Google shows them', () => {
    for (const video of howToVideos) {
      const parts = buildVideoObject(video, origin).hasPart
      expect(buildVideoObject(video, origin, { clips: false })).not.toHaveProperty('hasPart')
      if (video.duration < MIN_CLIP_SECONDS || video.chapters.length < 2) {
        expect(parts, video.slug).toBeUndefined()
        continue
      }
      expect(parts).toHaveLength(video.chapters.length)
      parts.forEach((part, index) => {
        expect(part['@type']).toBe('Clip')
        expect(part.url).toBe(`${origin}/videos/${video.slug}?t=${part.startOffset}`)
        expect(part.endOffset).toBeGreaterThan(part.startOffset)
        expect(part.name).toBe(video.chapters[index].title)
      })
      expect(chapterSpans(video).at(-1)!.end).toBe(video.duration)
    }
    expect(howToVideos.filter((video) => buildVideoObject(video, origin).hasPart).length).toBeGreaterThanOrEqual(5)
  })

  it('formats durations for machines and for people', () => {
    expect(isoDuration(41.4)).toBe('PT41S')
    expect(isoDuration(60)).toBe('PT1M')
    expect(isoDuration(75.2)).toBe('PT1M15S')
    expect(clockTime(61.9)).toBe('1:01')
    expect(durationLabel(41.4)).toBe('41 שניות')
    expect(durationLabel(60)).toBe('דקה')
    expect(durationLabel(75)).toBe('דקה ו-15 שניות')
  })

  it('leaves the title card out of the transcript', () => {
    for (const video of howToVideos) {
      expect(transcriptCues(video).some((cue) => cue.text === video.title), video.slug).toBe(false)
    }
  })
})

describe('how-to video player and pages', () => {
  const player = read('components/pages/videos/HowToVideoPlayer.vue')

  it('never autoplays, keeps native controls and offers Hebrew captions', () => {
    expect(player).not.toMatch(/<video[^>]*\sautoplay/)
    expect(player).toMatch(/\scontrols\b/)
    expect(player).toMatch(/preload="metadata"/)
    expect(player).toMatch(/<track[\s\S]*?kind="captions"[\s\S]*?srclang="he"/)
    // The captions are burned into the picture; a default track would draw them twice.
    expect(player).not.toMatch(/<track[^>]*\sdefault\b/)
    // The clip comes from the asset CDN, so the player must request it with
    // CORS for the captions track to load.
    expect(player).toMatch(/crossorigin="anonymous"/)
  })

  it('loads clips and posters from the CDN and captions from the page origin', () => {
    const cdn = 'https://assets.formy.co.il/br'
    for (const video of howToVideos) {
      expect(resolvePublicAssetUrl(video.video, cdn)).toBe(`${cdn}${video.video}`)
      expect(resolvePublicAssetUrl(video.poster, cdn)).toBe(`${cdn}${video.poster}`)
    }
    // The track gets the raw path, never the CDN resolver.
    expect(player).toMatch(/:src="video\.captions"/)
    expect(player).not.toMatch(/publicAssetUrl\(video\.captions\)/)
  })

  it('keeps the CDN invalidation within CloudFront\'s 15 in-progress wildcard paths', () => {
    // deploy-prod.yml invalidates /{dir}/* and /br/{dir}/* for every top-level
    // public folder except _nuxt, plus the _fonts folder the build adds. Over
    // 15 and CloudFront rejects the call, which fails every deploy.
    const folders = readdirSync(resolve(clientRoot, 'public'), { withFileTypes: true })
      // The workflow's ./public-assets/*/ glob skips dot-folders such as .well-known.
      .filter((entry) => entry.isDirectory() && entry.name !== '_nuxt' && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
    const wildcards = 2 * new Set([...folders, '_fonts']).size
    expect(wildcards, folders.join(', ')).toBeLessThanOrEqual(15)
  })

  it('says above the player in which month the clip was recorded', () => {
    const page = read('pages/videos/[slug].vue')
    expect(page).toContain('const recordedLabel = hebrewMonthLabel(video.recordedMonth)')
    expect(page).toContain('הוקלט ב<time :datetime="video.recordedMonth" data-testid="video-recorded">{{ recordedLabel }}</time>')
    expect(page.indexOf('data-testid="video-recorded"')).toBeLessThan(page.indexOf('<HowToVideoPlayer'))
    // Each page names its own clip's month.
    expect(hebrewMonthLabel(getHowToVideo('signing-round-rental-agreement')!.recordedMonth)).toBe('אוקטובר 2026')
    for (const video of howToVideos) expect(hebrewMonthLabel(video.recordedMonth), video.slug).not.toBe('')
  })

  it('keeps the related clips beside the page, not in its main text', () => {
    const page = read('pages/videos/[slug].vue')
    // Other clips are complementary content: an <aside> with its own name.
    expect(page).toMatch(/<aside[^>]*aria-labelledby="more-videos-heading"/)
    expect(page).toContain('id="more-videos-heading"')
    // The page's own answer and the narration text stay in the main column.
    expect(page).toMatch(/<section[^>]*aria-labelledby="details-heading"/)
    expect(page.indexOf('id="details-heading"')).toBeLessThan(page.indexOf('id="transcript-heading"'))
  })

  it('embeds a clip on the feature pages it explains', () => {
    const embeds = {
      'pages/features/send-for-signature.vue': 'send-form-for-signature-whatsapp',
      'pages/features/digital-signature.vue': 'form-with-signature-from-template',
      'pages/features/conditional-logic.vue': 'conditional-logic-show-hide-field',
      'pages/features/responses-and-exports.vue': 'view-responses-download-pdf',
      'pages/features/ai-form-builder.vue': 'create-form-with-ai',
      'pages/features/ai-form-assistant.vue': 'create-form-with-ai',
    }
    // A page whose section nav lives in a data module names the section there.
    const sectionNavs: Record<string, string> = {
      'pages/features/ai-form-assistant.vue': 'data/seo/ai-form-assistant.js',
    }
    for (const [page, slug] of Object.entries(embeds)) {
      expect(read(page), page).toContain(`<HowToVideoEmbed slug="${slug}"`)
      expect(read(sectionNavs[page] ?? page), page).toContain(`id: 'video-${slug}'`)
    }
    expect(read('components/pages/videos/HowToVideoEmbed.vue')).toContain('clips: false')
  })
})

describe('YouTube metadata', () => {
  it('builds a chapter list YouTube accepts, or none', () => {
    for (const video of howToVideos) {
      const chapters = youtubeChapters(video.chapters, video.duration)
      if (!chapters.length) continue
      expect(chapters.length).toBeGreaterThanOrEqual(3)
      expect(chapters[0].time).toBe('0:00')
      chapters.forEach((chapter, index) => {
        const end = index + 1 < chapters.length ? chapters[index + 1].start : video.duration
        expect(end - chapter.start, `${video.slug} ${chapter.title}`).toBeGreaterThanOrEqual(10)
      })
    }
  })

  it('folds short chapters instead of publishing an invalid list', () => {
    expect(youtubeChapters([{ start: 0, title: 'א' }, { start: 4, title: 'ב' }, { start: 30, title: 'ג' }], 40)).toEqual([])
    expect(youtubeChapters([
      { start: 0, title: 'א' }, { start: 12, title: 'ב' }, { start: 15, title: 'ג' }, { start: 30, title: 'ד' },
    ], 45).map((chapter) => chapter.title)).toEqual(['א', 'ג', 'ד'])
  })

  it('links the description back to the watch page', () => {
    const text = youtubeDescription({
      title: 'כותרת',
      description: 'תיאור',
      watchUrl: 'https://formy.co.il/videos/x',
      chapters: [{ time: '0:00', start: 0, title: 'פתיחה' }],
      related: [{ label: 'קישור', url: 'https://formy.co.il/features' }],
    })
    expect(text).toContain('https://formy.co.il/videos/x')
    expect(text).toContain('0:00 פתיחה')
    expect(text).toContain('קישור: https://formy.co.il/features')
  })
})
