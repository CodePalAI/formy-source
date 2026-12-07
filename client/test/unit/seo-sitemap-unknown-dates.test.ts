import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { CHANGELOG_MONTHS } from '../../data/changelog/index.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, PUBLISHED_INTEGRATION_PATHS, pathIsInSitemapExclude } from '../../lib/seo/indexability-contract.js'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'
import { readTemplatePageOverride } from '../../lib/templates/template-page-validation.js'
import { israelMidnightIso } from '../../lib/video/media-time.js'

const artifact = vi.hoisted(() => ({
  raw: null as string | null,
  // Page overrides added to the committed ones (or replacing one), by slug.
  overrides: {} as Record<string, unknown>,
}))

const OVERRIDES_DIR = '/data/templates/pages/'
const OVERRIDE_FILE = /\/data\/templates\/pages\/([^/]+)\.json$/

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    readdirSync: (path: Parameters<typeof fs.readdirSync>[0], ...args: unknown[]) => {
      if (!String(path).endsWith(OVERRIDES_DIR)) return (fs.readdirSync as Function)(path, ...args)
      let names: string[] = []
      try {
        names = (fs.readdirSync as Function)(path, ...args)
      }
      catch {
        names = []
      }
      return [...new Set([...names, ...Object.keys(artifact.overrides).map(slug => `${slug}.json`)])].sort()
    },
    readFileSync: (path: Parameters<typeof fs.readFileSync>[0], ...args: unknown[]) => {
      if (String(path).endsWith('/data/seo/lastmod.generated.json')) {
        if (artifact.raw === null) throw new Error('Missing lastmod artifact')
        return artifact.raw
      }
      const slug = OVERRIDE_FILE.exec(String(path))?.[1]
      if (slug && Object.hasOwn(artifact.overrides, slug)) return JSON.stringify(artifact.overrides[slug])
      return (fs.readFileSync as Function)(path, ...args)
    },
  }
})

beforeEach(() => {
  vi.resetModules()
  artifact.overrides = {}
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve([]) }))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function entriesFrom(raw: string | null) {
  artifact.raw = raw
  const { default: sitemap } = await import('../../sitemap.js')
  expect(sitemap.autoLastmod).toBe(false)
  return sitemap.urls()
}

// The noindexed guides (the tax and National Insurance ones since 2026-11-26)
// are not in the sitemap at all.
const listedPosts = blogPosts.filter(post => !pathIsInSitemapExclude(`/blog/${post.slug}`))

const reviewIso = (date: string) => new Date(israelMidnightIso(date)!).toISOString()

// A page override's `last_reviewed` is an authored date, like a blog post's
// updatedAt: the sitemap dates the template page by it whatever the artifact
// says (client/data/templates/README.md). Read from the committed overrides
// (and this file's fixtures) exactly as the sitemap reads them, so a file the
// page ignores dates nothing here either.
function reviewDates() {
  const dir = new URL(`../..${OVERRIDES_DIR}`, import.meta.url)
  const dates = new Map<string, string>()
  for (const name of (readdirSync(dir) as string[]).filter(file => file.endsWith('.json'))) {
    const slug = name.slice(0, -'.json'.length)
    let override: { last_reviewed?: string } | null = null
    try {
      override = readTemplatePageOverride(JSON.parse(String(readFileSync(new URL(name, dir), 'utf8'))), { slug })
    }
    catch {
      override = null
    }
    if (override?.last_reviewed) dates.set(`/templates/${slug}`, reviewIso(override.last_reviewed))
  }
  return dates
}

const newest = (...values: Array<string | null | undefined>) => (
  values.filter((value): value is string => Boolean(value)).sort().at(-1) ?? null
)

// An owned template's `revamped_at` is authored too, and dates its page the
// same way, whatever the artifact says (README, "Owned templates").
function revampDates() {
  const dates = new Map<string, string>()
  for (const [slug, file] of readTemplateContentFiles()) {
    if (isFormyOwned(file)) dates.set(`/templates/${slug}`, reviewIso(file.revamped_at))
  }
  return dates
}

// A monthly changelog digest's `updatedAt` is authored as well: the day its
// entries last changed (client/data/changelog/index.js). The sitemap dates the
// digest by it whatever the artifact says.
function changelogDates() {
  return new Map(CHANGELOG_MONTHS
    .filter((month: { entries: unknown[] }) => month.entries.length > 0)
    .map((month: { slug: string, updatedAt: string }) => [`/changelog/${month.slug}`, reviewIso(month.updatedAt)]))
}

// url → the newest authored date of a page: a template page's review and
// revamp, a changelog digest's update.
function authoredDates(reviewed = reviewDates()) {
  const revamped = revampDates()
  const changelog = changelogDates()
  return new Map([...new Set([...reviewed.keys(), ...revamped.keys(), ...changelog.keys()])]
    .map(url => [url, newest(reviewed.get(url), revamped.get(url), changelog.get(url))!]))
}

describe('sitemap unknown modification dates', () => {
  it.each([
    ['missing', null],
    ['unreadable', '{'],
    ['empty', '{}'],
    ['invalid per-URL dates', JSON.stringify({
      pages: { '/pricing': 'not a date' },
      entries: { '/templates/form-101': 'not a date' },
    })],
    ['only family dates', JSON.stringify({
      staticMarketing: '2026-10-12T00:00:00Z',
      templateContent: '2026-10-12T00:00:00Z',
      templateTypes: '2026-10-12T00:00:00Z',
      templateIndustries: '2026-10-12T00:00:00Z',
      solutions: '2026-10-12T00:00:00Z',
      comparisons: '2026-10-12T00:00:00Z',
      blog: '2099-01-01T00:00:00Z',
      integrations: '2026-10-12T00:00:00Z',
      videos: '2026-10-12T00:00:00Z',
    })],
  ])('keeps useful URLs without inventing lastmod when the artifact is %s', async (_case, raw) => {
    const entries = await entriesFrom(raw)
    const paths = entries.map(entry => entry.url)
    expect(paths).toEqual(expect.arrayContaining([
      ...INDEXABLE_STATIC_MARKETING_PATHS,
      ...PUBLISHED_INTEGRATION_PATHS,
      '/templates/form-101',
    ]))
    expect(entries.length).toBeGreaterThan(300)
    const authored = authoredDates()
    for (const entry of entries) {
      if (!entry.url.startsWith('/blog/')) {
        expect(entry.lastmod, entry.url).toBe(authored.get(entry.url) ?? null)
      }
    }
    expect(listedPosts.length).toBeLessThan(blogPosts.length)
    for (const post of blogPosts.filter(post => !listedPosts.includes(post))) {
      expect(paths, post.slug).not.toContain(`/blog/${post.slug}`)
    }
    for (const post of listedPosts) {
      expect(entries.find(entry => entry.url === `/blog/${post.slug}`)?.lastmod)
        .toBe(new Date(post.updatedAt || post.publishedAt).toISOString())
    }
  })

  it('uses only the requested URL’s valid date when the artifact is partial', async () => {
    const iso = '2026-08-01T09:30:00.000Z'
    const blogIso = '2026-10-12T09:30:00.000Z'
    const entries = await entriesFrom(JSON.stringify({
      staticMarketing: '2026-10-12T00:00:00Z',
      templateContent: '2026-10-12T00:00:00Z',
      integrations: '2026-10-12T00:00:00Z',
      blog: '2099-01-01T00:00:00Z',
      pages: { '/pricing': iso },
      entries: {
        '/templates/form-101': iso,
        [PUBLISHED_INTEGRATION_PATHS[0]]: iso,
        [`/blog/${listedPosts[0].slug}`]: blogIso,
      },
    }))
    const dated = ['/pricing', '/templates/form-101', PUBLISHED_INTEGRATION_PATHS[0]]
    const authored = authoredDates()
    for (const entry of entries.filter(entry => !entry.url.startsWith('/blog/'))) {
      expect(entry.lastmod, entry.url).toBe(newest(dated.includes(entry.url) ? iso : null, authored.get(entry.url)))
    }
    for (const post of listedPosts) {
      const authored = new Date(post.updatedAt || post.publishedAt).getTime()
      const expected = new Date(Math.max(
        authored, post.slug === listedPosts[0].slug ? new Date(blogIso).getTime() : 0,
      )).toISOString()
      expect(entries.find(entry => entry.url === `/blog/${post.slug}`)?.lastmod, post.slug).toBe(expected)
    }
    const { buildTemplateDetailSitemapEntry } = await import('../../sitemap.js')
    expect(buildTemplateDetailSitemapEntry('form-101').lastmod).toBe(iso)
    expect(buildTemplateDetailSitemapEntry('form-116').lastmod).toBeNull()
  })

  it('dates a template page by its override’s review date, and only that page', async () => {
    const gitIso = '2025-08-01T09:30:00.000Z'
    artifact.overrides = {
      'form-101': { last_reviewed: '2025-09-01' }, // newer than its git date: the review wins
      'form-119': { last_reviewed: '2025-07-15' }, // older than its git date: git wins
      'form-135': { last_reviewed: '2025-12-01' }, // no git date: the review is the date (+02:00 in winter)
      'form-250': { last_reviewed: '2025-02-30' }, // not a date: the page ignores the file, and so does the sitemap
      'form-501': { intro: 'מילוי טופס 501 אונליין.' }, // no review date: nothing to date the page by
    }
    // The date a fixture's page gets, or its revamp's if that is newer: an
    // owned page is dated by its revamp as well (revampDates).
    const revamped = revampDates()
    const expectLastmod = (entries: Array<{ url: string, lastmod?: string | null }>, url: string, date: string | null) => (
      expect(entries.find(entry => entry.url === url)?.lastmod, url).toBe(newest(date, revamped.get(url)))
    )

    const dated = await entriesFrom(JSON.stringify({
      entries: { '/templates/form-101': gitIso, '/templates/form-119': gitIso },
    }))
    expectLastmod(dated, '/templates/form-101', '2025-08-31T21:00:00.000Z')
    expectLastmod(dated, '/templates/form-119', gitIso)
    expectLastmod(dated, '/templates/form-135', '2025-11-30T22:00:00.000Z')
    expectLastmod(dated, '/templates/form-250', null)
    expectLastmod(dated, '/templates/form-501', null)
    // Every other page keeps the date it had: none, or its committed review or revamp.
    const authored = authoredDates()
    const fixtures = Object.keys(artifact.overrides).map(slug => `/templates/${slug}`)
    for (const entry of dated) {
      if (entry.url.startsWith('/blog/') || fixtures.includes(entry.url)) continue
      expect(entry.lastmod, entry.url).toBe(authored.get(entry.url) ?? null)
    }

    vi.resetModules()
    const missing = await entriesFrom(null)
    expectLastmod(missing, '/templates/form-101', '2025-08-31T21:00:00.000Z')
    expectLastmod(missing, '/templates/form-119', '2025-07-14T21:00:00.000Z')
    expectLastmod(missing, '/templates/form-135', '2025-11-30T22:00:00.000Z')
    expectLastmod(missing, '/templates/form-250', null)
  })
})
