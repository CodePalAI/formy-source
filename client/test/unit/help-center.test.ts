import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import he from '../../i18n/lang/he.json'
import blockTypes from '../../data/blocks_types.json'
import integrationMetaHe from '../../data/integrations/meta.he.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { AUTHOR_IDS } from '../../data/authors.js'
import {
  HELP_CENTER_PATH,
  HELP_CENTER_VERIFIED_AT,
  getHelpArticle,
  helpArticles,
  helpCenterCapabilities,
} from '../../data/help/catalog.js'
import { HELP_CATEGORIES } from '../../data/help/categories.js'
import { HELP_SCREENSHOTS, HELP_SCREENSHOTS_CAPTURED_AT } from '../../data/help/screenshots.js'
import { SIGNATURE_SCREENSHOTS } from '../../data/seo/signature-screenshots.js'
import { LIMITS as AI_LIMITS } from '../../data/seo/ai-form-assistant.js'
import { SCREENSHOTS as CALCULATED_FIELDS_SCREENSHOTS } from '../../data/seo/calculated-fields.js'
import { SCREENSHOTS as REPEATABLE_ITEMS_SCREENSHOTS } from '../../data/seo/repeatable-items.js'
import { SCREENSHOTS as RESPONSES_SCREENSHOTS } from '../../data/seo/responses-and-exports.js'
import { SCREENSHOTS as PREFILLED_LINKS_SCREENSHOTS } from '../../data/seo/prefilled-links.js'
import { SCREENSHOTS as ACCESS_CONTROLS_SCREENSHOTS } from '../../data/seo/form-access-controls.js'
import { SCREENSHOTS as GOOGLE_DRIVE_SCREENSHOTS } from '../../data/seo/google-drive-integration.js'
import { SCREENSHOTS as AI_ASSISTANTS_SCREENSHOTS } from '../../data/seo/ai-assistants.js'
import { FEATURE_HERO_SCREENSHOTS } from '../../data/seo/feature-hero-screenshots.js'
import { HELP_BLOCK_LABELS, HELP_COMPONENT_LABELS, HELP_UI_LABELS, helpLabel } from '../../data/help/ui-labels.js'
import { collectHelpStrings, helpRichTextLabelKeys, helpRichTextLinks, parseHelpRichText } from '../../lib/help/rich-text.js'
import { helpWordForms, normalizeHelpText, searchHelpEntries } from '../../lib/help/search.js'
import { HELP_PLAN_NAMES, formatCount, planRows } from '../../lib/help/plans.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { howToVideoCatalog } from '../../data/seo/how-to-videos.catalog.js'
import { normalizeSignupRef } from '../../lib/auth/signup-ref.js'
import {
  INDEXABLE_STATIC_MARKETING_PATHS,
  PUBLISHED_INTEGRATION_SLUGS,
  pathIsIndexableMarketingRoute,
  staticMarketingPageSources,
} from '../../lib/seo/indexability-contract.js'
import { STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { collectMarketingPages, currentCapabilityIndex } from '../../scripts/seo/page-provenance-inventory.mjs'
import { linkResolves } from '../../scripts/seo/internal-link-audit.mjs'
import { getHelpArticleUrls } from '../../sitemap.js'
import { ENTRY_PARSERS } from '../../scripts/seo/lastmod-entry-parsers.mjs'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')

const heValue = (key: string) => key.split('.').reduce<unknown>(
  (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
  he,
)

type HelpBody = {
  intro: string[]
  before: string[]
  steps: Array<{ title: string, text: string, note?: string, figure?: string }>
  check: string[]
  checkFigures?: string[]
  sections?: Array<{ title: string, paragraphs?: string[], list?: string[], table?: { caption: string, headers: string[], rows: string[][] }, notes?: string[], figure?: string }>
  problems: Array<{ problem: string, fix: string }>
  limits: { caption: string, headers: string[], rows: string[][] }
  limitNotes?: string[]
  cannot: string[]
  related: Array<{ to: string, label: string }>
}

const bodies = new Map<string, HelpBody>()
for (const article of helpArticles) {
  bodies.set(article.slug, (await import(`../../data/help/articles/${article.slug}.js`)).default as HelpBody)
}
const allStrings = (slug: string) => collectHelpStrings(bodies.get(slug))

describe('help center catalog', () => {
  it('has one body file per article, and no body without an entry', () => {
    const files = readdirSync(resolve(clientRoot, 'data/help/articles')).filter((name) => name.endsWith('.js')).map((name) => name.slice(0, -3)).sort()
    expect(files).toEqual(helpArticles.map((article) => article.slug).sort())
  })

  it('gives every article a unique slug, title, title tag and description', () => {
    for (const field of ['slug', 'title', 'metaTitle', 'metaDescription'] as const) {
      const values = helpArticles.map((article) => article[field])
      expect(new Set(values).size, field).toBe(values.length)
    }
  })

  it('writes titles and descriptions to the family conventions', () => {
    for (const article of helpArticles) {
      expect(article.slug, article.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      expect(article.metaTitle.endsWith(' | Formy'), article.slug).toBe(true)
      expect(article.metaTitle.length, article.slug).toBeLessThanOrEqual(60)
      expect(article.metaTitle, `${article.slug} opens with Hebrew`).toMatch(/^[\u0590-\u05FF]/)
      expect(article.metaDescription.length, article.slug).toBeGreaterThanOrEqual(110)
      expect(article.metaDescription.length, article.slug).toBeLessThanOrEqual(160)
      expect(article.title, article.slug).toMatch(/^איך /)
    }
  })

  it('puts every article in a known section, and shows no empty section', () => {
    const ids = HELP_CATEGORIES.map((category) => category.id)
    for (const article of helpArticles) expect(ids, article.slug).toContain(article.category)
    for (const category of HELP_CATEGORIES) {
      expect(helpArticles.some((article) => article.category === category.id), category.id).toBe(true)
    }
  })

  it('links only published setup guides from the hub', () => {
    for (const category of HELP_CATEGORIES) {
      for (const slug of category.guides || []) {
        expect(PUBLISHED_INTEGRATION_SLUGS, slug).toContain(slug)
        expect((integrationMetaHe as Record<string, unknown>)[slug], slug).toBeTruthy()
      }
    }
  })

  it('records provenance the way the drift report reads it', () => {
    const index = currentCapabilityIndex() as Map<string, unknown>
    for (const article of helpArticles) {
      const record = article.provenance
      expect(Object.keys(record).sort(), article.slug).toEqual(['approvedBy', 'author', 'capabilities', 'lastVerified'])
      expect(record.approvedBy, article.slug).toBe(STANDING_APPROVAL.approval)
      expect(AUTHOR_IDS, article.slug).toContain(record.author)
      expect(record.lastVerified, article.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(record.capabilities.length, article.slug).toBeGreaterThan(0)
      for (const id of record.capabilities) expect(index.has(id), `${article.slug}: ${id}`).toBe(true)
      expect(article.publishedAt <= article.updatedAt, article.slug).toBe(true)
    }
    expect(STATIC_PAGE_PROVENANCE[HELP_CENTER_PATH].capabilities).toEqual(helpCenterCapabilities())
    expect(STATIC_PAGE_PROVENANCE[HELP_CENTER_PATH].lastVerified).toBe(HELP_CENTER_VERIFIED_AT)
    const covered = collectMarketingPages().filter((page: { family: string }) => page.family === 'help')
    expect(covered.map((page: { url: string }) => page.url).sort()).toEqual(helpArticles.map((article) => `/help/${article.slug}`).sort())
  })

  it('keeps the catalog parseable per entry, provenance left out of the dated text', () => {
    const source = read('client/data/help/catalog.js')
    const entries = ENTRY_PARSERS.slugArray(source)
    expect([...entries.keys()].sort()).toEqual(helpArticles.map((article) => article.slug).sort())
    for (const [slug, text] of entries) {
      expect(text, slug).not.toContain('provenance')
      expect(text, slug).toContain(getHelpArticle(slug)!.title)
    }
  })

  it('names a how-to video only when that video has a watch page', () => {
    for (const article of helpArticles) {
      if (!article.video) continue
      expect(howToVideoCatalog.some((video: { slug: string }) => video.slug === article.video), article.slug).toBe(true)
    }
  })
})

describe('help article bodies', () => {
  it('has every section an article needs', () => {
    for (const [slug, body] of bodies) {
      expect(body.intro.length, slug).toBeGreaterThan(0)
      expect(body.before.length, slug).toBeGreaterThan(0)
      expect(body.steps.length, slug).toBeGreaterThanOrEqual(4)
      expect(body.check.length, slug).toBeGreaterThan(0)
      expect(body.problems.length, slug).toBeGreaterThanOrEqual(4)
      expect(body.limits.rows.length, slug).toBeGreaterThan(0)
      expect(body.cannot.length, slug).toBeGreaterThan(0)
      expect(body.related.length, slug).toBeGreaterThanOrEqual(2)
      for (const row of body.limits.rows) expect(row.length, slug).toBe(body.limits.headers.length)
      for (const section of body.sections || []) {
        for (const row of section.table?.rows || []) expect(row.length, slug).toBe(section.table!.headers.length)
      }
    }
  })

  it('renders the configured upload size in help examples without a raw placeholder', () => {
    expect(read('api/app/Service/AI/AiAttachmentTypes.php'))
      .toContain(`public const MAX_KILOBYTES_PER_FILE = ${AI_LIMITS.fileMb * 1024};`)
    const key = 'forms.create.wizard.document_too_large'
    expect(helpLabel(key)).toBe(HELP_UI_LABELS[key].replace('{mb}', String(AI_LIMITS.fileMb)))
    expect(helpLabel(key)).not.toContain('{mb}')
  })

  it('quotes only interface labels that exist, spelled as the product spells them', () => {
    const used = new Set<string>()
    for (const article of helpArticles) {
      for (const text of allStrings(article.slug)) {
        for (const key of helpRichTextLabelKeys(text)) {
          used.add(key)
          expect(helpLabel(key), `${article.slug}: [[${key}]]`).not.toBeNull()
        }
      }
    }
    for (const [key, value] of Object.entries(HELP_UI_LABELS)) {
      expect(heValue(key), `he.json ${key}`).toBe(value)
      expect(used.has(key), `${key} is listed but no article quotes it`).toBe(true)
    }
    for (const [type, title] of Object.entries(HELP_BLOCK_LABELS)) {
      expect((blockTypes as Record<string, { title: string }>)[type]?.title, `blocks_types.json ${type}`).toBe(title)
    }
    for (const [key, { text, file }] of Object.entries(HELP_COMPONENT_LABELS)) {
      expect(read(file), `${file} still renders ${key}`).toContain(text)
      expect(used.has(key), `${key} is listed but no article quotes it`).toBe(true)
    }
  })

  it('links only to pages that resolve, never through a redirect or with a ref', () => {
    for (const article of helpArticles) {
      const links = [
        ...allStrings(article.slug).flatMap((text) => helpRichTextLinks(text)),
        ...bodies.get(article.slug)!.related.map((link) => link.to),
        article.feature.to,
      ]
      for (const to of links) {
        expect(to, article.slug).not.toMatch(/[?&]ref=/)
        if (to.startsWith('https://')) continue
        if (to === '/verify') continue
        expect(linkResolves(to), `${article.slug} -> ${to}`).toBe(true)
      }
      for (const link of bodies.get(article.slug)!.related) {
        const target = getHelpArticle(link.to.replace(/^\/help\//, ''))
        if (target) expect(link.label, `${article.slug} -> ${link.to}`).toBe(target.title)
        expect(link.to, article.slug).not.toBe(`/help/${article.slug}`)
      }
      expect(article.feature.to, article.slug).toMatch(/^\/features\//)
      expect(INDEXABLE_STATIC_MARKETING_PATHS, article.slug).toContain(article.feature.to)
    }
  })

  it('leaves no stray markup and no character outside the subset font', () => {
    for (const article of helpArticles) {
      for (const text of allStrings(article.slug)) {
        const plain = parseHelpRichText(text).filter((part) => part.type === 'text').map((part) => part.text).join('')
        expect(plain, `${article.slug}: ${text}`).not.toMatch(/\[\[|\]\]|\]\(|<\/?[a-z]/i)
        expect(text, `${article.slug}: arrows are outside the subset font`).not.toMatch(/[\u2190-\u21FF]/)
      }
    }
  })

  it('states the plan facts the plan matrix holds', () => {
    const signing = bodies.get('signing-round-signer-order')!
    const freeSteps = FALLBACK_PLAN_MATRIX.tiers.free.limits.max_signing_steps
    const freeSigned = FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit
    expect(signing.intro.join(' ')).toContain(`עד ${freeSteps} שלבים`)
    expect(signing.intro.join(' ')).toContain(`עד ${freeSigned} מסמכים חתומים`)
    expect(signing.limits.rows[0]).toEqual([HELP_PLAN_NAMES.free, String(freeSteps), `${freeSigned} בחודש קלנדרי`])
    const rows = bodies.get('add-item-rows')!.limits.rows
    expect(rows.map((row) => row[1])).toEqual(FALLBACK_PLAN_MATRIX.tier_order.map((tier: string) => (FALLBACK_PLAN_MATRIX.tiers[tier].features.repeatable_groups ? 'כלולה' : 'לא כלולה')))
    expect(planRows([(tier: { limits: { ai_generations_per_month: number | null } }) => String(tier.limits.ai_generations_per_month)])[0]).toEqual(['Free', '10'])
    expect(formatCount(1500)).toBe('1,500')
  })
})

/** Width and height of a JPEG, and whether it carries APP1 (Exif or XMP). */
function jpegInfo(bytes: Buffer) {
  expect(bytes.readUInt16BE(0)).toBe(0xFFD8)
  let offset = 2
  let app1 = false
  while (offset < bytes.length) {
    const marker = bytes.readUInt16BE(offset)
    const length = bytes.readUInt16BE(offset + 2)
    if (marker === 0xFFE1) app1 = true
    if (marker === 0xFFC0 || marker === 0xFFC2) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7), app1 }
    }
    offset += 2 + length
  }
  throw new Error('No SOF marker')
}

/** Width and height of a WebP, and the names of its RIFF chunks. */
function webpInfo(bytes: Buffer) {
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF')
  expect(bytes.toString('ascii', 8, 12)).toBe('WEBP')
  const chunks: string[] = []
  let size = { width: 0, height: 0 }
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const name = bytes.toString('ascii', offset, offset + 4)
    const length = bytes.readUInt32LE(offset + 4)
    const data = offset + 8
    chunks.push(name)
    if (name === 'VP8 ') size = { width: bytes.readUInt16LE(data + 6) & 0x3FFF, height: bytes.readUInt16LE(data + 8) & 0x3FFF }
    else if (name === 'VP8L') {
      const bits = bytes.readUInt32LE(data + 1)
      size = { width: (bits & 0x3FFF) + 1, height: ((bits >> 14) & 0x3FFF) + 1 }
    } else if (name === 'VP8X') size = { width: bytes.readUIntLE(data + 4, 3) + 1, height: bytes.readUIntLE(data + 7, 3) + 1 }
    offset = data + length + (length % 2)
  }
  return { ...size, chunks }
}

// A reused shot names its source as `<file>#<key>`; these are the sources'
// own records, so the help center repeats their file, size and alt text.
const SCREENSHOT_SOURCES: Record<string, Record<string, { jpg: string, width: number, height: number, alt: string }>> = {
  'data/seo/signature-screenshots.js': SIGNATURE_SCREENSHOTS,
  'data/seo/calculated-fields.js': CALCULATED_FIELDS_SCREENSHOTS,
  'data/seo/repeatable-items.js': REPEATABLE_ITEMS_SCREENSHOTS,
  'data/seo/responses-and-exports.js': RESPONSES_SCREENSHOTS,
  'data/seo/prefilled-links.js': PREFILLED_LINKS_SCREENSHOTS,
  'data/seo/form-access-controls.js': ACCESS_CONTROLS_SCREENSHOTS,
  'data/seo/google-drive-integration.js': GOOGLE_DRIVE_SCREENSHOTS,
  'data/seo/ai-assistants.js': AI_ASSISTANTS_SCREENSHOTS,
  'data/seo/feature-hero-screenshots.js': FEATURE_HERO_SCREENSHOTS,
}

const figuresOf = (body: HelpBody) => [
  ...body.steps.map((step) => step.figure),
  ...(body.checkFigures || []),
  ...(body.sections || []).map((section) => section.figure),
].filter(Boolean) as string[]

describe('help article screenshots', () => {
  const shots = Object.entries(HELP_SCREENSHOTS)

  it('ships each one as WebP and JPEG, at the size it declares, without metadata', () => {
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/[a-z0-9-]+-he(?:-\d+)?\.webp$/)
      expect(shot.jpg, key).toBe(shot.webp.replace(/\.webp$/, '.jpg'))
      const jpeg = jpegInfo(readFileSync(resolve(clientRoot, `public${shot.jpg}`)))
      const webp = webpInfo(readFileSync(resolve(clientRoot, `public${shot.webp}`)))
      expect({ width: jpeg.width, height: jpeg.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect({ width: webp.width, height: webp.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect(jpeg.app1, `${key}: Exif or XMP left in the JPEG`).toBe(false)
      expect(webp.chunks.filter((chunk) => ['EXIF', 'XMP '].includes(chunk)), key).toEqual([])
      expect(['phone', 'narrow', 'wide'], key).toContain(shot.display)
      expect(shot.capturedAt, key).toMatch(/^2026-(10-(1[6789]|23)|11-1[0134]|12-06)$/)
    }
  })

  it('describes each one in Hebrew and says the data is invented', () => {
    for (const [key, shot] of shots) {
      expect(shot.alt, key).toMatch(/[\u0590-\u05FF]/)
      expect(shot.alt.length, key).toBeGreaterThan(80)
      expect(shot.caption, key).toMatch(/נתונים בדויים\.$/)
      expect(shot.caption, key).not.toBe(shot.alt)
    }
  })

  it('captured its own on the day it says, and repeats a reused one exactly as its source does', () => {
    for (const [key, shot] of shots) {
      if (!shot.source) {
        expect(shot.jpg, key).toMatch(/^\/img\/product\/help-[a-z-]+-he\.jpg$/)
        expect(['2026-10-17', '2026-10-18', '2026-10-19', '2026-10-23', '2026-11-10', '2026-11-11', '2026-12-06'], key).toContain(shot.capturedAt)
        continue
      }
      const [file, sourceKey] = shot.source.split('#')
      if (file.endsWith('.vue')) {
        // The SMS page keeps its figures in the page itself.
        const page = read(`client/${file}`)
        expect(page, key).toContain(shot.jpg)
        expect(page, key).toContain(shot.alt)
        expect(page, key).toMatch(new RegExp(`${shot.width}[\\s\\S]{0,120}${shot.height}`))
        continue
      }
      const original = SCREENSHOT_SOURCES[file]?.[sourceKey]
      expect(original, `${key}: ${shot.source}`).toBeDefined()
      expect({ jpg: shot.jpg, width: shot.width, height: shot.height, alt: shot.alt }, key)
        .toEqual({ jpg: original!.jpg, width: original!.width, height: original!.height, alt: original!.alt })
    }
  })

  it('puts every one next to a step, a check or a section, once', () => {
    const used: string[] = []
    for (const [slug, body] of bodies) {
      const figures = figuresOf(body)
      expect(new Set(figures).size, slug).toBe(figures.length)
      for (const key of figures) expect(HELP_SCREENSHOTS, `${slug}: ${key}`).toHaveProperty(key)
      used.push(...figures)
    }
    expect([...used].sort()).toEqual(Object.keys(HELP_SCREENSHOTS).sort())
    // Every article but the in-editor AI assistant (which needs an AI key to
    // show anything real) has at least one.
    expect([...bodies].filter(([, body]) => figuresOf(body).length === 0).map(([slug]) => slug)).toEqual(['ai-assistant-edit-form'])
  })
})

describe('help center registration', () => {
  it('is an indexable family with a hub in the static sitemap', () => {
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(HELP_CENTER_PATH)
    expect(pathIsIndexableMarketingRoute('/help/add-calculated-field')).toBe(true)
    expect(staticMarketingPageSources(HELP_CENTER_PATH)).toEqual(expect.arrayContaining(['client/pages/help/index.vue', 'client/data/help/catalog.js']))
    expect(getHelpArticleUrls().map((entry: { url: string }) => entry.url)).toEqual(helpArticles.map((article) => `/help/${article.slug}`))
  })

  it('has a Hebrew label in the HTML sitemap, an llms.txt section and a live keyword-map cluster', () => {
    expect(read('client/pages/sitemap.vue')).toContain("'/help':")
    const llms = read('client/public/llms.txt')
    expect(llms).toContain('https://formy.co.il/help\n')
    for (const article of helpArticles) expect(llms, article.slug).toContain(`https://formy.co.il/help/${article.slug}`)
    const map = JSON.parse(read('client/data/seo/keyword-map.json'))
    const cluster = map.clusters.find((entry: { id: string }) => entry.id === 'help-center')
    expect(cluster.status).toBeUndefined()
    const targets = new Set(cluster.keywords.map((keyword: { target: string }) => keyword.target))
    for (const article of helpArticles) expect(targets.has(`/help/${article.slug}`), article.slug).toBe(true)
    expect(cluster.keywords.every((keyword: { status: string }) => keyword.status === 'live')).toBe(true)
  })

  it('records its signups under an allowlisted ref family', () => {
    expect(normalizeSignupRef('help')).toBe('help')
    for (const article of helpArticles) {
      expect(normalizeSignupRef(`help_${article.slug}`), article.slug).toBe(`help_${article.slug.replaceAll('-', '_')}`)
    }
  })

  it('is linked from the footer, the capability directory and each article\'s capability page', () => {
    expect(read('client/components/global/SiteFooter.vue')).toContain("{ to: '/help', label:")
    expect(read('client/pages/features/index.vue')).toContain('to="/help"')
    // Content review of 2026-12-06 took this guide's callout off its capability page: there it sat under
    // the export how-to as if it were that section's full version. It is reached from /help and from
    // continue-receipt-numbering instead, and its own page still links the capability page.
    const withoutCallout = new Set(['choose-client-from-list'])
    for (const article of helpArticles) {
      const page = read(`client/pages${article.feature.to}.vue`)
      const callout = `<HelpArticleCallout to="/help/${article.slug}"`
      if (withoutCallout.has(article.slug)) {
        expect(page, `${article.feature.to} has no callout to /help/${article.slug}`).not.toContain(callout)
        continue
      }
      expect(page, `${article.feature.to} links /help/${article.slug}`).toContain(callout)
    }
  })

  it('sends the editor\'s analytics help button to the article, not to a Crisp article', () => {
    const settings = read('client/components/open/forms/components/form-components/FormAnalyticsSettings.vue')
    expect(settings).toContain('help-path="/help/add-meta-pixel-or-ga4"')
    expect(settings).not.toContain('how-to-add-analytics-in-my-form')
    expect(getHelpArticle('add-meta-pixel-or-ga4')).not.toBeNull()
  })

  it('has a batch brief that registers the hub and the family in the launch scorecard', () => {
    const brief = read('docs/seo/briefs/help/_batch-2026-10-17.md')
    expect(brief).toMatch(/^urls: \[\/help, \/help\/\*\]$/m)
    expect(brief).toContain(STANDING_APPROVAL.approval)
    expect(existsSync(resolve(clientRoot, 'pages/help/[slug].vue'))).toBe(true)
  })
})

describe('help search', () => {
  const entries = helpArticles.map((article) => ({
    to: `/help/${article.slug}`,
    title: article.title,
    summary: article.summary,
    category: HELP_CATEGORIES.find((category) => category.id === article.category)!.title,
    terms: article.terms,
  }))

  it('folds Hebrew prefixes, final letters, niqqud and case', () => {
    expect(normalizeHelpText('לאקסל!')).toBe('לאקסל')
    expect(helpWordForms('לאקסל')).toContain('אקסל')
    expect(normalizeHelpText('שָׁלוֹם')).toBe('שלומ')
    expect(normalizeHelpText('GA4')).toBe('ga4')
  })

  it.each([
    ['אקסל', '/help/export-responses-to-excel'],
    ['לאקסל', '/help/export-responses-to-excel'],
    ['סיסמה', '/help/form-password-and-closing-date'],
    ['סבב חתימות', '/help/signing-round-signer-order'],
    ['דרייב', '/help/connect-google-drive'],
    ['פיקסל', '/help/add-meta-pixel-or-ga4'],
    ['ga4', '/help/add-meta-pixel-or-ga4'],
    ['claude', '/help/connect-chatgpt-or-claude'],
    ['מע״מ', '/help/add-calculated-field'],
    ['וורדפרס', '/help/embed-form-on-website'],
  ])('finds %s', (query, path) => {
    expect(searchHelpEntries(entries, query)[0]?.to).toBe(path)
  })

  it('returns nothing for a blank query, and requires every word', () => {
    expect(searchHelpEntries(entries, '  ')).toEqual([])
    expect(searchHelpEntries(entries, 'אקסל קוואנטי')).toEqual([])
  })
})
