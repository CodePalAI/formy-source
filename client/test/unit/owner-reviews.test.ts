import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getAuthor, getPerson, TOMER_GAL } from '~/data/authors.js'
import { OWNER_REVIEW_START, OWNER_REVIEWS, PAGE_REVIEWERS } from '~/data/seo/owner-reviews.js'
import {
  addOwnerReviewToJsonLd,
  addOwnerReviewToJsonLdScripts,
  normalizeReviewPath,
  ownerReviewJsonLd,
  ownerReviewsFor,
  ownerReviewsForEnglish,
} from '~/lib/seo/owner-review.js'
import { isCalendarDate } from '~/lib/seo/page-provenance.js'
import { collectMarketingPages } from '../../scripts/seo/page-provenance-inventory.mjs'

// The owner-review step (docs/seo/decision-log/2026-11-04-helpful-content-who.md):
// a page Tomer Gal read and checked himself says so, with the date, and its
// WebPage node carries reviewedBy and lastReviewed. Every other page says only
// that he wrote, edited and approved it. Both come from data/seo/owner-reviews.js.

const CLIENT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..')
const PAGES = join(CLIENT, 'pages')
const ORIGIN = 'https://formy.co.il'

// Today in Israel, where the reviews happen.
const todayInIsrael = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())

// The page file that renders a URL: pages/<path>.vue, pages/<path>/index.vue,
// or the [param].vue of its parent directory.
function pageSource(url: string): string | null {
  const segments = url === '/' ? [] : url.slice(1).split('/')
  for (const candidate of [join(PAGES, ...segments) + '.vue', join(PAGES, ...segments, 'index.vue')]) {
    if (segments.length && existsSync(candidate)) return candidate
  }
  if (!segments.length) return join(PAGES, 'index.vue')
  const dir = join(PAGES, ...segments.slice(0, -1))
  if (!existsSync(dir)) return null
  const dynamic = readdirSync(dir).find(file => /^\[[^\]]+\]\.vue$/.test(file))
  return dynamic ? join(dir, dynamic) : null
}

// Components that render a ContentProvenanceNote of their own.
const NOTE_HOLDERS = ['ChangelogMethod', 'IndustryHubGuide']

// Whether a page file has a place for the dated line: an OwnerReviewNote, a
// ContentProvenanceNote that shows it, or a component that holds one.
function hasPlacement(source: string): boolean {
  const text = readFileSync(source, 'utf8')
  if (/<OwnerReviewNote\b/.test(text)) return true
  if (NOTE_HOLDERS.some(name => new RegExp(`<${name}\\b`).test(text))) return true
  const notes = text.match(/<ContentProvenanceNote\b[^>]*>/g) || []
  return notes.some(tag => !/:review="false"/.test(tag))
}

type Page = { url: string, family: string }
type Registry = Record<string, unknown>

// Everything wrong with a registry, as sentences; [] when it is sound.
function registryProblems(reviews: Registry, {
  pages,
  reviewers = PAGE_REVIEWERS as Record<string, { kind: string, profession?: string, disclosure?: string }>,
  people = getPerson as (id: string) => unknown,
  today = todayInIsrael(),
  placement = (url: string) => {
    const source = pageSource(url)
    return Boolean(source && hasPlacement(source))
  },
}: {
  pages: Page[]
  reviewers?: Record<string, { kind: string, profession?: string, disclosure?: string }>
  people?: (id: string) => unknown
  today?: string
  placement?: (url: string) => boolean
}): string[] {
  const problems: string[] = []
  const indexable = new Map(pages.map(page => [page.url, page]))
  for (const [path, entry] of Object.entries(reviews)) {
    if (normalizeReviewPath(path) !== path) problems.push(`${path}: write the key as ${normalizeReviewPath(path)}`)
    const page = indexable.get(path)
    if (!page) problems.push(`${path}: not an indexable page`)
    else if (page.family === 'exempt') problems.push(`${path}: a legal or navigation page, which is not reviewed`)
    else if (!placement(path)) problems.push(`${path}: its page file has no place for the line; add <OwnerReviewNote> near its byline`)

    const records = ([] as unknown[]).concat(entry)
    if (!records.length) problems.push(`${path}: no review record`)
    const seen = new Set<string>()
    for (const record of records as Record<string, unknown>[]) {
      const extra = Object.keys(record ?? {}).filter(key => !['reviewedOn', 'reviewer', 'note'].includes(key))
      if (extra.length) problems.push(`${path}: unknown field ${extra.join(', ')}`)
      const reviewedOn = record?.reviewedOn
      if (!isCalendarDate(reviewedOn)) problems.push(`${path}: reviewedOn ${String(reviewedOn)} is not a YYYY-MM-DD date`)
      else if ((reviewedOn as string) > today) problems.push(`${path}: reviewedOn ${reviewedOn} is in the future`)
      else if ((reviewedOn as string) < OWNER_REVIEW_START) problems.push(`${path}: reviewedOn ${reviewedOn} is before ${OWNER_REVIEW_START}, when the step began`)
      const reviewer = record?.reviewer as string
      if (!Object.hasOwn(reviewers, reviewer ?? '') || !people(reviewer)) problems.push(`${path}: unknown reviewer ${String(reviewer)}`)
      if (seen.has(reviewer)) problems.push(`${path}: ${reviewer} has two records; keep the latest`)
      seen.add(reviewer)
      if ('note' in (record ?? {}) && (typeof record.note !== 'string' || !record.note.trim())) problems.push(`${path}: an empty note`)
    }
  }
  return problems
}

describe('the owner-review registry', () => {
  const pages = collectMarketingPages() as Page[]

  it('starts on 2026-11-04 and holds only real, dated reviews by known people', () => {
    expect(OWNER_REVIEW_START).toBe('2026-11-04')
    expect(registryProblems(OWNER_REVIEWS, { pages })).toEqual([])
  })

  it('is frozen, so nothing adds a review while the site runs', () => {
    expect(Object.isFrozen(OWNER_REVIEWS)).toBe(true)
  })

  it('lets only known people review, and the owner is the author', () => {
    for (const [id, reviewer] of Object.entries(PAGE_REVIEWERS)) {
      expect(getPerson(id), id).not.toBeNull()
      expect(['owner', 'professional']).toContain(reviewer.kind)
      if (reviewer.kind === 'owner') expect(getAuthor(id), id).not.toBeNull()
      else {
        expect(typeof reviewer.profession === 'string' && reviewer.profession.trim(), `${id} profession`).toBeTruthy()
        expect(typeof reviewer.disclosure === 'string' && reviewer.disclosure.trim(), `${id} disclosure`).toBeTruthy()
      }
    }
    expect(PAGE_REVIEWERS['tomer-gal']).toEqual({ kind: 'owner' })
  })

  it('catches every kind of bad record', () => {
    const page = pages.find(entry => entry.url.startsWith('/blog/'))!.url
    const legal = pages.find(entry => entry.family === 'exempt')!.url
    const problems = registryProblems({
      [page]: [
        { reviewedOn: '2026-11-31', reviewer: 'tomer-gal' },
        { reviewedOn: '2026-11-05', reviewer: 'tomer-gal', note: ' ' },
      ],
      '/blog/no-such-post': { reviewedOn: '2026-11-03', reviewer: 'tomer-gal' },
      [legal]: { reviewedOn: '2026-11-05', reviewer: 'someone-else', approvedBy: 'x' },
      [`${page}/`]: { reviewedOn: '2026-12-01', reviewer: 'tomer-gal' },
    }, { pages, today: '2026-11-20' })
    expect(problems).toEqual([
      `${page}: reviewedOn 2026-11-31 is not a YYYY-MM-DD date`,
      `${page}: tomer-gal has two records; keep the latest`,
      `${page}: an empty note`,
      '/blog/no-such-post: not an indexable page',
      '/blog/no-such-post: reviewedOn 2026-11-03 is before 2026-11-04, when the step began',
      `${legal}: a legal or navigation page, which is not reviewed`,
      `${legal}: unknown field approvedBy`,
      `${legal}: unknown reviewer someone-else`,
      `${page}/: write the key as ${page}`,
      `${page}/: not an indexable page`,
      `${page}/: reviewedOn 2026-12-01 is in the future`,
    ])
  })

  it('refuses a page whose file has no place for the line', () => {
    const page = pages.find(entry => entry.url.startsWith('/blog/'))!.url
    expect(registryProblems({ [page]: { reviewedOn: '2026-11-05', reviewer: 'tomer-gal' } }, { pages, today: '2026-11-20', placement: () => false }))
      .toEqual([`${page}: its page file has no place for the line; add <OwnerReviewNote> near its byline`])
  })

  it('finds the page file of every indexable page', () => {
    const unresolved = pages.filter(page => !pageSource(page.url)).map(page => page.url)
    expect(unresolved).toEqual([])
  })

  it('has a place for the line on every page that can be reviewed', () => {
    // Pages with a ContentProvenanceNote show it inside the note; the others
    // carry an OwnerReviewNote near their byline or in their hero. The pages
    // about the people themselves are not reviewed.
    const people = new Set(['/about', '/authors/tomer-gal'])
    const missing = pages
      .filter(page => page.family !== 'exempt' && !people.has(page.url))
      .map(page => ({ url: page.url, source: pageSource(page.url)! }))
      .filter(({ source }) => !hasPlacement(source))
      .map(({ url, source }) => `${url} (${relative(CLIENT, source)})`)
    expect(missing).toEqual([])
  })

  it('shows the line only on the pages in the registry', () => {
    const reviewed = pages.filter(page => ownerReviewsFor(page.url).length).map(page => page.url)
    expect(reviewed.sort()).toEqual(Object.keys(OWNER_REVIEWS).sort())
  })
})

describe('the dated review line', () => {
  const reviews = { '/blog/example': { reviewedOn: '2026-11-12', reviewer: 'tomer-gal' } }

  it('says who read and checked the page, and when', () => {
    const [review] = ownerReviewsFor('/blog/example', { reviews })
    expect(review.text).toBe('תומר גל קרא ובדק את העמוד הזה ב-12 בנובמבר 2026.')
    expect(review).toMatchObject({ reviewer: 'tomer-gal', kind: 'owner', name: 'תומר גל', path: '/authors/tomer-gal', reviewedOn: '2026-11-12', dateLabel: '12 בנובמבר 2026' })
  })

  it('finds the page whatever the URL carries', () => {
    for (const path of ['/blog/example/', '/blog/example?utm_source=x', '/blog/example#faq', 'blog/example']) {
      expect(ownerReviewsFor(path, { reviews }), path).toHaveLength(1)
    }
    expect(normalizeReviewPath('/')).toBe('/')
    expect(normalizeReviewPath('')).toBe('/')
    expect(ownerReviewsFor('/blog/other', { reviews })).toEqual([])
  })

  it('adds his own note after the line', () => {
    const [review] = ownerReviewsFor('/blog/example', { reviews: { '/blog/example': { ...reviews['/blog/example'], note: 'בדקתי את הסכומים מול האתר של רשות המסים.' } } })
    expect(review.text).toBe('תומר גל קרא ובדק את העמוד הזה ב-12 בנובמבר 2026. הערה: בדקתי את הסכומים מול האתר של רשות המסים.')
  })

  it('never guesses a reviewer or a date', () => {
    expect(ownerReviewsFor('/x', { reviews: { '/x': { reviewedOn: '2026-11-12', reviewer: 'someone' } } })).toEqual([])
    expect(ownerReviewsFor('/x', { reviews: { '/x': { reviewedOn: '12.11.2026', reviewer: 'tomer-gal' } } })).toEqual([])
    expect(ownerReviewsFor('/x', { reviews: { '/x': { reviewedOn: '2026-11-12', reviewer: 'adva-bar' } } })).toEqual([])
  })

  it('names a professional reviewer with his profession and disclosure, newest review first', () => {
    // A fixture only: no professional reviews pages today.
    const reviewer = { name: 'בודק לדוגמה', sameAs: [] }
    const options = {
      reviews: { '/x': [{ reviewedOn: '2026-11-12', reviewer: 'tomer-gal' }, { reviewedOn: '2026-11-20', reviewer: 'fixture' }] },
      reviewers: { ...PAGE_REVIEWERS, fixture: { kind: 'professional', profession: 'רואה חשבון', disclosure: 'הוא לא עובד ב-Formy ולא קיבל תשלום על הבדיקה.' } },
      people: (id: string) => (id === 'fixture' ? reviewer : getPerson(id)),
    }
    expect(ownerReviewsFor('/x', options).map(review => review.text)).toEqual([
      'בודק לדוגמה, רואה חשבון, קרא ובדק את העמוד הזה ב-20 בנובמבר 2026. הוא לא עובד ב-Formy ולא קיבל תשלום על הבדיקה.',
      'תומר גל קרא ובדק את העמוד הזה ב-12 בנובמבר 2026.',
    ])
    // English pages carry only the owner's line, which has an English wording.
    expect(ownerReviewsForEnglish('/x', options).map(review => review.text)).toEqual([
      'Tomer Gal read and checked this page on 12 November 2026.',
    ])
    expect(ownerReviewJsonLd('/x', ORIGIN, options)).toEqual({
      reviewedBy: [
        { '@type': 'Person', name: 'בודק לדוגמה' },
        expect.objectContaining({ '@id': `${ORIGIN}/authors/tomer-gal#person` }),
      ],
      lastReviewed: '2026-11-20',
    })
  })
})

describe('reviewedBy and lastReviewed', () => {
  const options = { reviews: { '/blog/example': { reviewedOn: '2026-11-12', reviewer: 'tomer-gal' } } }
  const canonical = `${ORIGIN}/blog/example`

  it('go on the page WebPage node and nowhere else', () => {
    const graph = {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebPage', '@id': `${canonical}#webpage`, url: canonical, name: 'x' },
        { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, item: { '@type': 'WebPage', '@id': canonical } }] },
        { '@type': 'FAQPage', '@id': `${canonical}#faq`, url: canonical },
        { '@type': 'WebPage', '@id': `${ORIGIN}/blog/other`, url: `${ORIGIN}/blog/other` },
      ],
    }
    const out = JSON.parse(addOwnerReviewToJsonLd(JSON.stringify(graph), { path: '/blog/example', origin: ORIGIN, ...options }))
    const [page, breadcrumbs, faq, other] = out['@graph']
    expect(page.reviewedBy).toMatchObject({ '@type': 'Person', '@id': `${ORIGIN}/authors/tomer-gal#person`, name: TOMER_GAL.name })
    // The review line names him in text and shows no photo, so the node has none.
    expect(page.reviewedBy).not.toHaveProperty('image')
    expect(page.lastReviewed).toBe('2026-11-12')
    expect(breadcrumbs).toEqual(graph['@graph'][1])
    expect(faq).toEqual(graph['@graph'][2])
    expect(other).toEqual(graph['@graph'][3])
  })

  it('reach an article page through its mainEntityOfPage, and an FAQPage when it is the only page node', () => {
    const article = { '@context': 'https://schema.org', '@type': 'Article', mainEntityOfPage: { '@type': 'WebPage', '@id': canonical } }
    const out = JSON.parse(addOwnerReviewToJsonLd(JSON.stringify(article), { path: '/blog/example', origin: ORIGIN, ...options }))
    expect(out.reviewedBy).toBeUndefined()
    expect(out.mainEntityOfPage.lastReviewed).toBe('2026-11-12')

    const faq = { '@context': 'https://schema.org', '@type': 'FAQPage', url: canonical }
    expect(JSON.parse(addOwnerReviewToJsonLd(JSON.stringify(faq), { path: '/blog/example', origin: ORIGIN, ...options })).lastReviewed).toBe('2026-11-12')
  })

  it('leave a page with no review, or no WebPage node, exactly as it was', () => {
    const page = JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage', url: `${ORIGIN}/blog/other` })
    expect(addOwnerReviewToJsonLd(page, { path: '/blog/other', origin: ORIGIN, ...options })).toBe(page)
    const product = JSON.stringify({ '@context': 'https://schema.org', '@type': 'SoftwareApplication', url: canonical })
    expect(addOwnerReviewToJsonLd(product, { path: '/blog/example', origin: ORIGIN, ...options })).toBe(product)
    expect(addOwnerReviewToJsonLd('not json', { path: '/blog/example', origin: ORIGIN, ...options })).toBe('not json')
    // The real registry is empty, so no page gets them today.
    const real = JSON.stringify({ '@type': 'WebPage', url: canonical })
    expect(addOwnerReviewToJsonLd(real, { path: '/blog/example', origin: ORIGIN })).toBe(real)
  })

  it('go on the WebPage node, not the FAQPage, when a page has them in separate scripts', () => {
    const webPage = JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage', '@id': `${canonical}#webpage`, url: canonical })
    const faq = JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', '@id': `${canonical}#faq`, url: canonical })
    const organization = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', url: `${ORIGIN}/` })
    const [organizationOut, faqOut, webPageOut] = addOwnerReviewToJsonLdScripts([organization, faq, webPage], { path: '/blog/example', origin: ORIGIN, ...options })
    expect(organizationOut).toBe(organization)
    expect(faqOut).toBe(faq)
    expect(JSON.parse(webPageOut).lastReviewed).toBe('2026-11-12')

    // With no plain WebPage node anywhere, the FAQPage is the page node.
    const [, faqOnly] = addOwnerReviewToJsonLdScripts([organization, faq], { path: '/blog/example', origin: ORIGIN, ...options })
    expect(JSON.parse(faqOnly).lastReviewed).toBe('2026-11-12')
    // No review on record: every script comes back as it was.
    expect(addOwnerReviewToJsonLdScripts([organization, faq, webPage], { path: '/blog/example', origin: ORIGIN })).toEqual([organization, faq, webPage])
  })

  it('come from the same record as the line', () => {
    const [review] = ownerReviewsFor('/blog/example', options)
    expect(ownerReviewJsonLd('/blog/example', ORIGIN, options)).toEqual({
      reviewedBy: [expect.objectContaining({ name: review.name, url: `${ORIGIN}${review.path}` })],
      lastReviewed: review.reviewedOn,
    })
  })

  it('the plugin does nothing until a page is reviewed', () => {
    const plugin = readFileSync(join(CLIENT, 'plugins/owner-review-jsonld.js'), 'utf8')
    expect(plugin).toContain('if (!Object.keys(OWNER_REVIEWS).length) return')
    expect(plugin).toContain('addOwnerReviewToJsonLdScripts(scripts.map((script) => script.json), { path, origin })')
  })

  it('the plugin keeps the helpers out of the app entry until a page is reviewed', () => {
    const plugin = readFileSync(join(CLIENT, 'plugins/owner-review-jsonld.js'), 'utf8')
    const staticImports = plugin.split('\n').filter((line) => /^import\b/.test(line))
    expect(staticImports.some((line) => line.includes('owner-review.js'))).toBe(false)
    expect(staticImports.some((line) => line.includes('authors.js'))).toBe(false)
    const dynamicImport = plugin.indexOf("await import('~/lib/seo/owner-review.js')")
    expect(dynamicImport).toBeGreaterThan(plugin.indexOf('if (!Object.keys(OWNER_REVIEWS).length) return'))
  })
})
