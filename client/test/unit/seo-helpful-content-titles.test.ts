import { readdirSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { GOV_FORM_SOURCES } from '../../data/seo/gov-form-sources.js'
import { DATED_TITLES } from '../../data/seo/ymyl-sources.js'

// Helpful content scorecard rows CQ-6 and SE-9
// (docs/seo/page-brief-and-definition-of-done.md#the-helpful-content-scorecard):
// a title or H1 that exaggerates ("המדריך המלא", "השוואה מלאה", "הכי"), claims
// to be official when it isn't the authority's own document, or carries a
// year nobody checked is evidence of Low quality in Google's rater guidelines
// (5.2) and a search-engine-first signal on Google's helpful content page.
//
// Two checks, both ratchets: what is listed below is what the 2026-11 audit
// found and has yet to fix. A new offender fails; so does a listed one that
// has been fixed, until its line is deleted here.
//
// 1. The title fields the repository declares (blog, comparison, solution and
//    template pages): no exaggeration, "רשמי" only for a government form whose
//    official file or service the page links, and a year only when
//    DATED_TITLES in data/seo/ymyl-sources.js records its basis and check.
// 2. The strong exaggerations anywhere in the Hebrew content sources (link
//    labels and body text repeat page titles, and Google reads both).

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (relativePath: string) => readFileSync(resolve(clientRoot, relativePath), 'utf8')

// Hebrew has no \b: a word starts after a space, a quote, a bracket, a dash
// or the start of the string, and may carry a one-letter prefix (ה, ו, ב, ל,
// מ, ש) or two (וה, שה, מה).
const BEFORE = String.raw`(?:^|[\s"'(\[\-–—:,|/])`
const AFTER = String.raw`(?=$|[\s"'),.\]\-–—:;!?|/])`
const PREFIX = '(?:וה|שה|מה|ה|ו|ב|ל|מ|ש)?'

// Exaggerations that never describe a Formy page truthfully.
const STRONG_EXAGGERATIONS: Array<[string, RegExp]> = [
  ['המדריך המלא', /המדריך המלא/],
  ['מדריך מלא', /(?<!ה)מדריך מלא/],
  ['המדריך השלם', /המדריך השלם/],
  ['מדריך שלם', /(?<!ה)מדריך שלם/],
  ['מדריך מקיף', /(?:ה)?מדריך (?:ה)?מקיף/],
  ['השוואה מלאה', /השוואה מלאה/],
  ['כל מה שצריך לדעת', /כל מה שצריך לדעת/],
  ['אולטימטיבי', /אולטימטיבי/],
]

// Weaker words that are fine in body text but not in a title or an H1.
const TITLE_ONLY_EXAGGERATIONS: Array<[string, RegExp]> = [
  ['הכי', new RegExp(`${BEFORE}(?:ו)?הכי${AFTER}`)],
  ['הטוב ביותר', /הטוב(?:ה|ים|ות)? ביותר/],
  ['מספר 1', /(?:מספר|מס') 1(?!\d)|#1(?!\d)/],
]

const OFFICIAL = new RegExp(`${BEFORE}${PREFIX}רשמי(?:ת|ים|ות)?${AFTER}`)
const YEAR = /(?<!\d)(20\d\d)(?!\d)/g

type TitleRow = { path: string, field: string, text: string }

const titleRows = (): TitleRow[] => {
  const rows: TitleRow[] = []
  const push = (path: string, field: string, text: unknown) => {
    if (typeof text === 'string' && text.trim()) rows.push({ path, field, text })
  }
  for (const post of blogPosts) {
    push(`/blog/${post.slug}`, 'title', post.title)
    push(`/blog/${post.slug}`, 'metaTitle', post.metaTitle)
  }
  for (const page of comparisonPages) {
    push(`/compare/${page.slug}`, 'title', page.title)
    push(`/compare/${page.slug}`, 'metaTitle', page.metaTitle)
  }
  for (const page of solutionPages) {
    push(`/solutions/${page.slug}`, 'title', page.title)
    push(`/solutions/${page.slug}`, 'metaTitle', page.metaTitle)
  }
  const contentDir = resolve(clientRoot, 'data/templates/content')
  for (const file of readdirSync(contentDir).filter(name => name.endsWith('.json')).sort()) {
    const slug = file.replace(/\.json$/, '')
    const record = JSON.parse(readFileSync(resolve(contentDir, file), 'utf8'))
    for (const source of [record.template, record.he, record.fallback]) {
      if (!source) continue
      for (const field of ['seo_title', 'h1', 'name']) push(`/templates/${slug}`, field, source[field])
    }
  }
  const pagesDir = resolve(clientRoot, 'data/templates/pages')
  for (const file of readdirSync(pagesDir).filter(name => name.endsWith('.json')).sort()) {
    const override = JSON.parse(readFileSync(resolve(pagesDir, file), 'utf8'))
    for (const field of ['seo_title', 'h1']) push(`/templates/${override.slug}`, `page.${field}`, override[field])
  }
  return rows
}

// A government form page links the authority's own file or service, so
// "PDF רשמי" or "הטופס הרשמי" there names the authority's document.
const officialAllowed = (path: string) => {
  const slug = path.startsWith('/templates/') ? path.slice('/templates/'.length) : ''
  const source = slug ? GOV_FORM_SOURCES[slug as keyof typeof GOV_FORM_SOURCES] : undefined
  return Boolean(source && (source.pdfUrl || source.officialUrl))
}

// Pages where "רשמי" refers to the authority's source rather than to Formy's
// page, with the reason.
const OFFICIAL_ALLOWED: Record<string, string> = {}

const yearAllowed = (path: string, year: string) => {
  const record = (DATED_TITLES as Record<string, { year?: string }>)[path]
  return Boolean(record && record.year === year)
}

const titleFindings = () => {
  const findings = new Set<string>()
  for (const { path, field, text } of titleRows()) {
    for (const [name, pattern] of [...STRONG_EXAGGERATIONS, ...TITLE_ONLY_EXAGGERATIONS]) {
      if (pattern.test(text)) findings.add(`${path} ${field}: ${name}`)
    }
    if (OFFICIAL.test(text) && !officialAllowed(path) && !OFFICIAL_ALLOWED[path]) {
      findings.add(`${path} ${field}: רשמי`)
    }
    for (const match of text.matchAll(YEAR)) {
      if (!yearAllowed(path, match[1])) findings.add(`${path} ${field}: ${match[1]}`)
    }
  }
  return [...findings].sort()
}

// Found by the 2026-11 helpful content audit (docs/seo/audits/2026-11-helpful-content/).
// Delete a line when its title is fixed; never add one.
const KNOWN_TITLE_FINDINGS = [
  '/blog/contact-form-guide metaTitle: מדריך מלא',
  '/blog/digital-signature-software-israel metaTitle: 2026',
  '/blog/digital-signature-software-israel title: השוואה מלאה',
  '/blog/event-registration-form-guide metaTitle: מדריך מלא',
  '/blog/google-forms-rtl-guide metaTitle: 2026',
]

// The Hebrew content sources a reader sees: page data, page and component
// templates, and the Hebrew locale.
const CONTENT_ROOTS = ['data', 'pages', 'components', 'i18n/lang/he.json']
const CONTENT_EXTENSIONS = ['.js', '.json', '.vue', '.ts', '.mjs']
const SKIP_DIRS = new Set(['node_modules', '.nuxt', '.output', 'dist', 'coverage'])
// Search research, not text a reader sees.
const SKIP_FILES = new Set(['data/seo/keyword-map.json', 'data/seo/keyword-research.generated.json'])

const contentFiles = () => {
  const files: string[] = []
  const walk = (absolute: string) => {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue
      const child = resolve(absolute, entry.name)
      if (entry.isDirectory()) walk(child)
      else if (CONTENT_EXTENSIONS.some(extension => entry.name.endsWith(extension)) && !SKIP_FILES.has(relative(clientRoot, child))) files.push(child)
    }
  }
  for (const root of CONTENT_ROOTS) {
    const absolute = resolve(clientRoot, root)
    if (root.endsWith('.json')) files.push(absolute)
    else walk(absolute)
  }
  return files.sort()
}

// Uses that are true as written, with the reason.
const PHRASE_ALLOWED = [
  // Pricing: the link and the heading lead to Formy's own plan table, which
  // lists every capability of every plan.
  'להשוואה מלאה בין כל המסלולים',
  'השוואה מלאה של כל היכולות',
  'השוואה מלאה בין המסלולים',
]

const phraseCounts = () => {
  const counts: Record<string, number> = {}
  for (const file of contentFiles()) {
    let text = readFileSync(file, 'utf8')
    for (const allowed of PHRASE_ALLOWED) text = text.split(allowed).join('')
    let count = 0
    for (const [, pattern] of STRONG_EXAGGERATIONS) {
      count += (text.match(new RegExp(pattern.source, 'g')) || []).length
    }
    if (count) counts[relative(clientRoot, file)] = count
  }
  return counts
}

// Occurrences per file found by the 2026-11 audit. Lower a number (or delete
// the line) when you fix one; never raise it.
const KNOWN_PHRASE_COUNTS: Record<string, number> = {
  'components/landing/LandingTopicHubs.vue': 3,
  'components/pages/help/HelpArticleCallout.vue': 1,
  'data/seo/barcode-scanner-field.js': 1,
  'data/seo/blog-posts.js': 11,
  'data/seo/comparison-pages.js': 4,
  'data/seo/solution-pages.js': 2,
  'data/templates/content/asset-disposal-record-form-template.json': 2,
  'data/templates/content/audience-feedback-and-satisfaction-survey-template.json': 1,
  'data/templates/content/building-committee-receipt-template.json': 2,
  'data/templates/content/delivery-receipt-form-template.json': 2,
  'data/templates/content/employee-equipment-handover-form-template.json': 2,
  'data/templates/content/supplier-performance-evaluation-form-template.json': 2,
  'data/templates/content/workplace-visitor-sign-in-form-template.json': 2,
  'i18n/lang/he.json': 1,
  'pages/blog/[slug].vue': 1,
  'pages/features/calculated-fields.vue': 1,
  'pages/features/hebrew-rtl-forms.vue': 4,
  'pages/features/slack-integration.vue': 2,
  'pages/templates/[slug].vue': 3,
}

describe('helpful content: titles and H1s don\'t exaggerate (CQ-6, SE-9)', () => {
  it('reads the title fields of every content family', () => {
    const rows = titleRows()
    const families = new Set(rows.map(row => row.path.split('/')[1]))
    expect([...families].sort()).toEqual(['blog', 'compare', 'solutions', 'templates'])
    expect(rows.length).toBeGreaterThan(600)
  })

  it('finds every exaggeration, unchecked year and misplaced "רשמי" the audit listed, and no new one', () => {
    expect(titleFindings()).toEqual([...KNOWN_TITLE_FINDINGS].sort())
  })

  it('catches what it should and spares what it should', () => {
    const exaggerates = (text: string) => [...STRONG_EXAGGERATIONS, ...TITLE_ONLY_EXAGGERATIONS].some(([, pattern]) => pattern.test(text))
    expect(exaggerates('חוזה שכירות: המדריך המלא')).toBe(true)
    expect(exaggerates('טופס הרשמה לאירוע — מדריך מלא')).toBe(true)
    expect(exaggerates('הדרך הכי פשוטה לחתום')).toBe(true)
    expect(exaggerates('מערכות חתימה: השוואה מלאה')).toBe(true)
    expect(exaggerates('מדריך מקיף לטופס 1345')).toBe(true)
    expect(exaggerates('חוזה שכירות: מה חייב להופיע בו, ותבנית לחתימה')).toBe(false)
    expect(exaggerates('הכיתה של יואב')).toBe(false)
    expect(OFFICIAL.test('טופס 101 להדפסה - PDF רשמי')).toBe(true)
    expect(OFFICIAL.test('מה בודקים רק במקור הרשמי')).toBe(true)
    expect(OFFICIAL.test('טופס הרשמה לאירוע עם מגבלת נרשמים')).toBe(false)
    expect(officialAllowed('/templates/form-101')).toBe(true)
    expect(officialAllowed('/templates/rental-agreement-form-template')).toBe(false)
  })

  it('records a basis and a check for every year it allows', () => {
    for (const [path, record] of Object.entries(DATED_TITLES as Record<string, { year: string, basis: string, checkedOn: string }>)) {
      expect(record.year, path).toMatch(/^20\d\d$/)
      expect(record.basis?.trim().length, path).toBeGreaterThan(0)
      expect(record.checkedOn, path).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(new Date(`${record.checkedOn}T00:00:00Z`).getTime(), path).toBeLessThanOrEqual(Date.now() + 24 * 60 * 60 * 1000)
    }
  })
})

describe('helpful content: no strong exaggeration anywhere in the Hebrew content (CQ-6)', () => {
  it('reads the content sources', () => {
    const files = contentFiles().map(file => relative(clientRoot, file))
    expect(files).toContain('data/seo/blog-posts.js')
    expect(files).toContain('i18n/lang/he.json')
    expect(files).toContain('pages/templates/[slug].vue')
  })

  it('holds every file at or below the audit\'s count, and at it until the count is lowered', () => {
    expect(phraseCounts()).toEqual(KNOWN_PHRASE_COUNTS)
  })
})
