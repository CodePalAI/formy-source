import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  COVER_AI_DISCLOSURE,
  IPTC_DIGITAL_SOURCE_TYPE,
  SCHEMA_DIGITAL_SOURCE_TYPE,
  SCREEN_ONLY_VIDEO_AI_DISCLOSURE,
  VIDEO_AI_DISCLOSURE,
  digitalSourceTypeXmp,
  videoAiDisclosure,
  videosAiDisclosure,
  withVideoAiDisclosure,
} from '~/lib/seo/ai-media.js'
import { buildTemplateVideoSitemapEntry, normalizeTemplateVideo } from '~/lib/templates/template-video-data.js'
import { contentProvenanceNote, hebrewDateLabel } from '~/lib/seo/content-provenance-note.js'
import { INTEGRATION_GUIDE_PROVENANCE } from '~/data/seo/integration-guide-provenance.js'
import { PROVENANCE_EXEMPT_PATHS, STATIC_PAGE_PROVENANCE } from '~/data/seo/page-provenance.js'
import { PUBLISHED_INTEGRATION_SLUGS } from '~/lib/seo/indexability-contract.js'
import { buildVideoObject, howToVideos } from '~/data/seo/how-to-videos'
import * as templatePageRuntime from '~/lib/templates/template-page-runtime.js'
import { embedFile, jpegSegments, parseArgs, readDigitalSourceType, withJpegXmp } from '../../../scripts/media/digital-source-type.mjs'
import { REMOVED_PORTRAIT_CUTS } from '../support/retired-portrait-cuts'

// SEO + GEO plan item #6: the "how this page was made" note, and what Formy's
// AI-made media say about themselves — in the file (IPTC), in the JSON-LD and
// next to the media on the page.
// https://developers.google.com/search/blog/2023/02/google-search-and-ai-content
// https://developers.google.com/search/docs/fundamentals/using-gen-ai-content

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

describe('the provenance note', () => {
  it('writes the check date by hand, the same on the server and in the browser', () => {
    expect(hebrewDateLabel('2026-10-16')).toBe('16 באוקטובר 2026')
    expect(hebrewDateLabel('2026-01-01')).toBe('1 בינואר 2026')
    for (const bad of [null, '', '2026-13-01', '2026-02-30', '16/10/2026']) expect(hebrewDateLabel(bad as any)).toBe('')
  })

  // Tomer Gal's decision of 2026-11-27 (docs/seo/decision-log/2026-11-27-authorship-narrow.md):
  // R on a page with his byline, I everywhere else, A only from data/seo/tomer-approvals.js.
  const R = 'תומר גל, שותף מייסד ו-CTO ב-Formy, אחראי לעמוד הזה, וכלי AI עזרו בטיוטה ובמחקר.'
  const I = 'העמוד נכתב בסיוע כלי AI.'
  const CHECKED = 'העובדות על Formy נבדקו מול המוצר ב-16 באוקטובר 2026.'
  const APPROVAL = { kind: 'approved', on: '2026-11-27', scope: 'page', commit: 'x', digest: 'sha256:x' }

  it('says on a byline page that he is responsible and AI tools helped, and when it was checked', () => {
    expect(contentProvenanceNote({ lastVerified: '2026-10-16', byline: true }).text).toBe(`${R} ${CHECKED}`)
  })

  it('says on every other page only that it was written with AI assistance, with no name', () => {
    const note = contentProvenanceNote({ lastVerified: '2026-10-16' })
    expect(note.text).toBe(`${I} ${CHECKED}`)
    expect(note.kind).toBe('impersonal')
    expect(note.text).not.toContain('תומר')
  })

  it('claims no check when the page has none on record, and never a malformed date', () => {
    expect(contentProvenanceNote({ lastVerified: null }).text).toBe(I)
    expect(contentProvenanceNote({ lastVerified: '2026-02-30', byline: true }).text).toBe(R)
    expect(contentProvenanceNote().lastVerified).toBeNull()
  })

  it('adds the approval line only from a whole-page approval record, after the check', () => {
    expect(contentProvenanceNote({ lastVerified: '2026-10-16', approval: APPROVAL }).text)
      .toBe(`${I} ${CHECKED} תומר גל, שותף מייסד ו-CTO ב-Formy, אישר את פרסום העמוד ב-27 בנובמבר 2026.`)
    for (const approval of [null, { ...APPROVAL, scope: 'section' }, { ...APPROVAL, kind: 'edited' }, { ...APPROVAL, on: '2026-02-30' }]) {
      expect(contentProvenanceNote({ approval: approval as any }).approvedOn).toBeNull()
    }
  })

  it('places another sentence about how the page was made after the approval', () => {
    expect(contentProvenanceNote({ extra: COVER_AI_DISCLOSURE, approval: APPROVAL }).text)
      .toBe(`${I} תומר גל, שותף מייסד ו-CTO ב-Formy, אישר את פרסום העמוד ב-27 בנובמבר 2026. התמונה בראש העמוד נוצרה ב-AI.`)
  })

  it('never says he edited or approved every page, and never claims a professional review', () => {
    for (const byline of [true, false]) {
      const text = contentProvenanceNote({ lastVerified: '2026-10-16', extra: COVER_AI_DISCLOSURE, byline }).text
      expect(text).toContain('כלי AI')
      expect(text).not.toMatch(/ערך ואישר|עורך ומאשר|כתב את העמוד|עורך דין|רואה חשבון|בדיקה ידנית|fact.?check|אישור קבוע|האישור הקבוע|אושר לפרסום/i)
    }
  })

  it('links the editorial policy, names him only on R and A, and dates the check in a <time>', () => {
    const component = read('components/global/ContentProvenanceNote.vue')
    expect(component).toContain('{{ verified }}<time :datetime="note.lastVerified">{{ note.verifiedLabel }}</time>')
    expect(component).toContain('{{ approved }}<time :datetime="note.approvedOn">{{ note.approvedLabel }}</time>')
    expect(component).toContain(':to="policyLink.to"')
    expect(component).toContain('<template v-if="byline">')
    expect(component).toContain("tomerApprovalFor(props.path ?? route.path)")
    expect(read('lib/seo/content-provenance-note.js')).toContain("{ to: '/editorial-policy', label: 'איך אנחנו כותבים תוכן' }")
  })
})

describe('where the note appears', () => {
  const NOTE = '<ContentProvenanceNote'

  it('is on the blog guides, the comparisons, the integration guides and the template pages', () => {
    expect(read('pages/blog/[slug].vue')).toMatch(/<ContentProvenanceNote\s+byline\s+:last-verified="post\.provenance\?\.lastVerified \?\? null"/)
    expect(read('pages/compare/[slug].vue')).toMatch(/<ContentProvenanceNote\s+byline\s+:last-verified="page\.provenance\?\.lastVerified \?\? null"/)
    expect(read('pages/integrations/[slug].vue')).toMatch(/<ContentProvenanceNote\s+byline\s+:last-verified="guideProvenance\?\.lastVerified \?\? null"/)
    // Template pages have no claims check on record (the family rule in
    // scripts/seo/page-provenance-inventory.mjs), so no date; a generated
    // cover in the hero is said too. A guide with a byline shows its
    // owner-review line by the byline instead (data/seo/owner-reviews.js).
    // Only Formy's own and official templates carry it: a user wrote theirs.
    const template = read('pages/templates/[slug].vue')
    expect(template).toMatch(/<ContentProvenanceNote\s+v-if="showTemplateProvenanceNote"\s+class="[^"]+"\s+:extra="templateCoverNote"\s+:byline="Boolean\(templateGuideAuthor\)"\s+:review="!templateGuideAuthor"\s+\/>/)
    expect(template).toMatch(/<OwnerReviewNote\s+v-if="templateGuideAuthor"/)
    expect(template).toContain("const templateCoverNote = computed(() => (templateHeroCover.value ? templatePageRuntime.COVER_AI_DISCLOSURE : ''))")
  })

  it('is never on a legal or policy page', () => {
    const files: Record<string, string> = {
      '/privacy-policy': 'pages/privacy-policy.vue',
      '/terms-conditions': 'pages/terms-conditions.vue',
      '/refund-policy': 'pages/refund-policy.vue',
      '/accessibility-statement': 'pages/accessibility-statement.vue',
      '/security-policy': 'pages/security-policy.vue',
      '/editorial-policy': 'pages/editorial-policy.vue',
    }
    for (const [path, file] of Object.entries(files)) {
      expect(PROVENANCE_EXEMPT_PATHS, path).toHaveProperty(path)
      expect(read(file), path).not.toContain(NOTE)
    }
  })

  it('is not doubled on pages that already say how they were made', () => {
    for (const file of [
      'pages/features/index.vue',
      'pages/integrations/index.vue',
      'pages/templates/israeli-government-forms.vue',
    ]) {
      const source = read(file)
      expect(source, file).toMatch(/כלי (?:AI|בינה מלאכותית) (?:עזרו|עוזרים)(?: לו)? בטיוט/)
      expect(source, file).not.toContain(NOTE)
    }
  })

  it('reads every integration guide\'s record from the light module the page imports', () => {
    const guideKeys = Object.keys(STATIC_PAGE_PROVENANCE).filter((path) => path.startsWith('/integrations/'))
    expect(guideKeys.sort()).toEqual(Object.keys(INTEGRATION_GUIDE_PROVENANCE).sort())
    for (const path of guideKeys) expect(STATIC_PAGE_PROVENANCE[path], path).toBe(INTEGRATION_GUIDE_PROVENANCE[path])
    for (const slug of PUBLISHED_INTEGRATION_SLUGS) {
      expect(INTEGRATION_GUIDE_PROVENANCE, slug).toHaveProperty(`/integrations/${slug}`)
    }
    // The page must not pull page-provenance.js, which imports whole page-copy modules.
    const page = read('pages/integrations/[slug].vue')
    expect(page).toContain("from '~/data/seo/integration-guide-provenance.js'")
    expect(page).not.toContain("data/seo/page-provenance")
    expect(read('data/seo/integration-guide-provenance.js').match(/^import /gm)).toHaveLength(1)
  })
})

describe('AI-made media', () => {
  it('uses the IPTC codes Google reads, and the matching schema.org members', () => {
    expect(IPTC_DIGITAL_SOURCE_TYPE).toEqual({
      trainedAlgorithmicMedia: 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia',
      compositeSynthetic: 'http://cv.iptc.org/newscodes/digitalsourcetype/compositeSynthetic',
    })
    expect(SCHEMA_DIGITAL_SOURCE_TYPE).toEqual({
      trainedAlgorithmicMedia: 'https://schema.org/TrainedAlgorithmicMediaDigitalSource',
      compositeSynthetic: 'https://schema.org/CompositeSyntheticDigitalSource',
    })
    const xmp = digitalSourceTypeXmp('compositeSynthetic')
    expect(xmp).toContain('Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/compositeSynthetic"')
    expect(xmp.startsWith('<?xpacket begin="\uFEFF"')).toBe(true)
    expect(() => digitalSourceTypeXmp('photo')).toThrow()
  })

  it('says what the videos are made of, after their own description', () => {
    expect(VIDEO_AI_DISCLOSURE).toContain('קול סינתטי')
    expect(VIDEO_AI_DISCLOSURE).toContain('כולל האנשים שבהן, נוצרו ב-AI')
    expect(VIDEO_AI_DISCLOSURE).toContain('הקלטה אמיתית של המוצר')
    expect(withVideoAiDisclosure('מדריך קצר')).toBe(`מדריך קצר. ${VIDEO_AI_DISCLOSURE}`)
    expect(withVideoAiDisclosure('מדריך קצר.')).toBe(`מדריך קצר. ${VIDEO_AI_DISCLOSURE}`)
    expect(withVideoAiDisclosure('')).toBe(VIDEO_AI_DISCLOSURE)
  })

  it('says only the voice is generated in a screen-only cut', () => {
    expect(SCREEN_ONLY_VIDEO_AI_DISCLOSURE).toBe('הקריינות בסרטון היא קול סינתטי שנוצר ב-AI. המסכים של Formy בסרטון הם הקלטה אמיתית של המוצר, עם נתוני הדגמה.')
    expect(SCREEN_ONLY_VIDEO_AI_DISCLOSURE).not.toMatch(/סצנות|האנשים/)
    expect(videoAiDisclosure({ screenOnly: true })).toBe(SCREEN_ONLY_VIDEO_AI_DISCLOSURE)
    expect(videoAiDisclosure({})).toBe(VIDEO_AI_DISCLOSURE)
    expect(videoAiDisclosure(null)).toBe(VIDEO_AI_DISCLOSURE)
    expect(withVideoAiDisclosure('מדריך קצר', SCREEN_ONLY_VIDEO_AI_DISCLOSURE)).toBe(`מדריך קצר. ${SCREEN_ONLY_VIDEO_AI_DISCLOSURE}`)
    // An industry hub's template videos, as a list: true of every one of them.
    const scenes = 'סצנות הפתיחה והסיום, כולל האנשים שבהן, נוצרו ב-AI'
    expect(videosAiDisclosure([{}, {}])).toBe(`בסרטונים האלה הקריינות היא קול סינתטי שנוצר ב-AI, וגם ${scenes}. המסכים של Formy בהם הם הקלטה אמיתית של המוצר, עם נתוני הדגמה.`)
    expect(videosAiDisclosure([{ screenOnly: true }, {}])).toBe(`בסרטונים האלה הקריינות היא קול סינתטי שנוצר ב-AI, ובחלקם גם ${scenes}. המסכים של Formy בהם הם הקלטה אמיתית של המוצר, עם נתוני הדגמה.`)
    expect(videosAiDisclosure([{ screenOnly: true }, { screenOnly: true }])).toBe('בסרטונים האלה הקריינות היא קול סינתטי שנוצר ב-AI. המסכים של Formy בהם הם הקלטה אמיתית של המוצר, עם נתוני הדגמה.')
    // Every how-to clip is cards and the recording: the AI onboarding video
    // since 2026-10-18, the other ten since 2026-10-19. The template videos
    // are re-cut the same way from 2026-10-19, a batch at a time (below).
    expect(howToVideos.filter((video) => !video.screenOnly).map((video) => video.slug)).toEqual([])
  })

  it('shows the disclosure that is true of the video wherever it plays', () => {
    expect(read('pages/videos/[slug].vue')).toContain('{{ aiDisclosure }}')
    expect(read('pages/videos/[slug].vue')).toContain('const aiDisclosure = videoAiDisclosure(video)')
    expect(read('components/pages/videos/HowToVideoEmbed.vue')).toContain('{{ aiDisclosure }}')
    expect(read('components/pages/videos/HowToVideoEmbed.vue')).toContain('const aiDisclosure = videoAiDisclosure(video)')
    expect(read('components/pages/forms/create/CreateOnboardingVideo.vue')).toContain('{{ videoAiDisclosure(video) }}')
    expect(read('components/pages/templates/TemplateVideo.vue').match(/\{\{ aiDisclosure \}\}/g)).toHaveLength(2)
    expect(read('components/pages/templates/TemplateVideo.vue')).toContain('const aiDisclosure = computed(() => videoAiDisclosure(props.video))')
    expect(read('components/pages/templates/IndustryHubGuide.vue')).toContain('{{ videoDisclosure }}')
    expect(read('components/pages/templates/IndustryHubGuide.vue')).toContain('const videoDisclosure = computed(() => videosAiDisclosure(props.guide.videos))')
    // A re-cut template video's data file says screenOnly (ftv package), and
    // its VideoObject and sitemap entry end with the screen-only line.
    for (const file of readdirSync(resolve(clientRoot, 'data/templates/videos')).filter((name) => name.endsWith('.json'))) {
      const data = JSON.parse(read(`data/templates/videos/${file}`))
      const model = normalizeTemplateVideo(data)
      const disclosure = data.screenOnly === true ? SCREEN_ONLY_VIDEO_AI_DISCLOSURE : VIDEO_AI_DISCLOSURE
      expect(videoAiDisclosure(model), file).toBe(disclosure)
      expect(buildTemplateVideoSitemapEntry(model, { origin: 'https://formy.co.il', baseUrl: 'https://cdn.formy.example/media/templates/' })?.description, file)
        .toBe(withVideoAiDisclosure(model.description, disclosure))
    }
    for (const video of howToVideos) {
      const object = buildVideoObject(video, 'https://formy.co.il')
      const disclosure = video.screenOnly ? SCREEN_ONLY_VIDEO_AI_DISCLOSURE : VIDEO_AI_DISCLOSURE
      expect(object.description, video.slug).toBe(withVideoAiDisclosure(video.description, disclosure))
      // A synthetic voice makes even a screen-only cut a composite.
      expect(object.digitalSourceType, video.slug).toBe(SCHEMA_DIGITAL_SOURCE_TYPE.compositeSynthetic)
    }
  })

  it('marks no how-to poster as a composite, because none shows a generated photo', () => {
    const dir = resolve(clientRoot, 'public/video/how-to')
    const posters = readdirSync(dir).filter((name) => name.endsWith('.jpg'))
    // Every main cut and portrait cut has its poster.
    expect(posters.length).toBe(howToVideos.length + readdirSync(dir).filter((name) => /-portrait\.[0-9a-f]{8}\.mp4$/.test(name)).length)
    // A screen-only cut's posters are a product capture and a title card,
    // with nothing generated in them, so they carry no IPTC field at all.
    for (const name of posters) {
      const bytes = readFileSync(join(dir, name))
      expect(readDigitalSourceType(bytes), name).toBeNull()
      expect(jpegSegments(bytes).filter((segment) => segment.marker === 0xE1), name).toHaveLength(0)
    }
    // The replaced vertical cuts' posters showed a generated photo and carried
    // the mark. They went with their cuts.
    expect(posters.filter((name) => REMOVED_PORTRAIT_CUTS.some((cut) => name.startsWith(`${cut}.`)))).toEqual([])
  })

  it('marks a generated cover in the template page\'s JSON-LD', () => {
    const page = read('pages/templates/[slug].vue')
    expect(page).toContain('digitalSourceType: templatePageRuntime.SCHEMA_DIGITAL_SOURCE_TYPE.trainedAlgorithmicMedia,')
    expect(templatePageRuntime.SCHEMA_DIGITAL_SOURCE_TYPE).toBe(SCHEMA_DIGITAL_SOURCE_TYPE)
    expect(templatePageRuntime.COVER_AI_DISCLOSURE).toBe(COVER_AI_DISCLOSURE)
    // Cover-only code loads with the template runtime (useTemplatePageExtras),
    // never in the page chunk every template shares. The route-SEO harness
    // (template-route-seo.test.ts) gets it the same way.
    expect(page).not.toMatch(/from\s+["']~\/lib\/seo\/ai-media/)
  })
})

describe('scripts/media/digital-source-type.mjs', () => {
  let dir = ''
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = ''
  })

  const copyOf = (source: string) => {
    dir = mkdtempSync(join(tmpdir(), 'formy-dst-'))
    const target = join(dir, 'image.jpg')
    copyFileSync(resolve(clientRoot, source), target)
    return target
  }

  it('adds one XMP segment after JFIF and keeps every other byte', () => {
    const original = readFileSync(resolve(clientRoot, 'public/img/authors/tomer-gal-96.jpg'))
    expect(readDigitalSourceType(original)).toBeNull()
    const written = withJpegXmp(original, digitalSourceTypeXmp('trainedAlgorithmicMedia'))
    expect(readDigitalSourceType(written)).toBe('trainedAlgorithmicMedia')
    const xmp = jpegSegments(written).find((segment) => segment.marker === 0xE1)!
    expect(Buffer.concat([written.subarray(0, xmp.start), written.subarray(xmp.end)]).equals(original)).toBe(true)
    // The first segment after SOI is still the JFIF header, when the file had one.
    if (original[3] === 0xE0) expect(jpegSegments(written)[0].marker).toBe(0xE0)
  })

  it('replaces an older packet rather than adding a second, and changes nothing on a rerun', () => {
    const file = copyOf('public/img/authors/tomer-gal-96.jpg')
    expect(embedFile(file, 'trainedAlgorithmicMedia')).toBe('written')
    expect(embedFile(file, 'trainedAlgorithmicMedia')).toBe('unchanged')
    expect(embedFile(file, 'compositeSynthetic')).toBe('written')
    const bytes = readFileSync(file)
    expect(readDigitalSourceType(bytes)).toBe('compositeSynthetic')
    expect(jpegSegments(bytes).filter((segment) => segment.marker === 0xE1)).toHaveLength(1)
  })

  it('refuses a format it cannot write without re-encoding, and bad arguments', () => {
    dir = mkdtempSync(join(tmpdir(), 'formy-dst-'))
    const avif = join(dir, 'image.avif')
    copyFileSync(resolve(clientRoot, 'public/img/authors/tomer-gal-96.jpg'), avif)
    expect(() => embedFile(avif, 'trainedAlgorithmicMedia')).toThrow(/avifenc --xmp/)
    expect(() => parseArgs(['embed', 'a.jpg'])).toThrow(/--type/)
    expect(() => parseArgs(['embed', '--type', 'photo', 'a.jpg'])).toThrow()
    expect(() => parseArgs(['check'])).toThrow(/at least one file/)
    expect(parseArgs(['check', '--expect', 'compositeSynthetic', 'a.jpg'])).toEqual({ command: 'check', code: 'compositeSynthetic', files: ['a.jpg'] })
  })
})
