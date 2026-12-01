// Template pages the audit took out of the index (NOINDEXED_TEMPLATES in
// lib/seo/indexability-contract.js): each one stays live with "noindex,
// follow", leaves every sitemap and every list of indexable pages, and carries
// out a noindex verdict of the audit. The fixture below stands for a listed
// template, so the mechanism is exercised even while the map is empty.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  INDEXABLE_STATIC_MARKETING_PATHS,
  LEGACY_MARKETING_REDIRECTS,
  NOINDEXED_TEMPLATES,
  NOINDEXED_TEMPLATE_PATHS,
  NOINDEXED_TEMPLATE_SLUGS,
  OWNER_SWEEP_APPROVAL,
  RETIRED_MARKETING_PATHS,
  SITEMAP_EXCLUDE_PATTERNS,
  isNoindexedTemplateSlug,
  pathIsDisallowedByProductionRobots,
  pathIsIndexableMarketingRoute,
  pathIsInSitemapExclude,
} from '../../lib/seo/indexability-contract.js'
import { canonicalMarketingLocation, withoutConsolidatedTemplates } from '../../lib/seo/internal-ref.js'
import { settledTemplatePageRobots, templatePageRobots } from '../../lib/templates/template-page-robots.js'
import { buildTemplateSitemapEntries } from '../../lib/templates/template-sitemap-entries.js'
import { verdictsJsonPath } from '../../scripts/seo/helpful-content-verdicts-md.mjs'

const { FIXTURE_SLUG, FIXTURE_PATH } = vi.hoisted(() => ({
  FIXTURE_SLUG: '__noindexed-template-fixture__',
  FIXTURE_PATH: '/templates/__noindexed-template-fixture__',
}))

// The contract as it reads with the fixture listed.
vi.mock('../../lib/seo/indexability-contract.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/seo/indexability-contract.js')>()
  const listed = (path: string) => actual.normalizePath(path).replace(/(.)\/+$/, '$1') === FIXTURE_PATH
  return {
    ...actual,
    NOINDEXED_TEMPLATE_PATHS: Object.freeze([...actual.NOINDEXED_TEMPLATE_PATHS, FIXTURE_PATH]),
    isNoindexedTemplateSlug: (slug: unknown) => slug === FIXTURE_SLUG || actual.isNoindexedTemplateSlug(slug),
    pathIsInSitemapExclude: (path: string) => listed(path) || actual.pathIsInSitemapExclude(path),
    pathIsIndexableMarketingRoute: (path: string) => !listed(path) && actual.pathIsIndexableMarketingRoute(path),
  }
})

const clientRoot = fileURLToPath(new URL('../..', import.meta.url))
const repoRoot = resolve(clientRoot, '..')
const listedTemplate = (slug: string) => ({ slug, publicly_listed: true })

describe('a noindexed template page', () => {
  it('asks to be left out of the index and keeps its links followed', () => {
    expect(templatePageRobots({ template: listedTemplate(FIXTURE_SLUG), unavailable: false })).toBe('noindex, follow')
    // The slug of the page's URL decides, when the page passes it.
    expect(templatePageRobots({ template: { publicly_listed: true }, unavailable: false, slug: FIXTURE_SLUG }))
      .toBe('noindex, follow')
    expect(templatePageRobots({ template: listedTemplate('listed-template'), unavailable: false })).toBeNull()
  })

  it('stays "noindex, nofollow" when the template is missing or unlisted, and says nothing during an outage', () => {
    expect(templatePageRobots({ template: null, unavailable: false, slug: FIXTURE_SLUG })).toBe('noindex, nofollow')
    expect(templatePageRobots({ template: { slug: FIXTURE_SLUG, publicly_listed: false }, unavailable: false }))
      .toBe('noindex, nofollow')
    expect(templatePageRobots({ template: null, unavailable: true, slug: FIXTURE_SLUG })).toBeNull()
  })

  it('keeps the server answer in the browser until the template settles', () => {
    expect(settledTemplatePageRobots({ pending: true, serverRobots: 'noindex, follow', template: null, unavailable: false, slug: FIXTURE_SLUG }))
      .toBe('noindex, follow')
    expect(settledTemplatePageRobots({ pending: false, template: listedTemplate(FIXTURE_SLUG), unavailable: false }))
      .toBe('noindex, follow')
    expect(settledTemplatePageRobots({ pending: false, template: { publicly_listed: true }, unavailable: false, slug: FIXTURE_SLUG }))
      .toBe('noindex, follow')
  })

  it('keeps the 301 that strips a ref or a trailing slash from its URL', () => {
    expect(pathIsIndexableMarketingRoute(FIXTURE_PATH)).toBe(false)
    expect(canonicalMarketingLocation(new URL(`https://formy.co.il${FIXTURE_PATH}/?ref=internal`))).toBe(FIXTURE_PATH)
    expect(canonicalMarketingLocation(new URL(`https://formy.co.il${FIXTURE_PATH}`))).toBeNull()
  })

  it('leaves the HTML sitemap but keeps its card in the catalog', () => {
    const entries = buildTemplateSitemapEntries({ templateContent: {
      [FIXTURE_SLUG]: { name: 'תבנית שיצאה מהאינדקס' },
      'listed-template': { name: 'תבנית באינדקס' },
    } })
    expect(entries.map((entry) => entry.url)).toEqual(['/templates/listed-template'])
    // "follow": the gallery, the hubs and the related cards may still link it.
    expect(withoutConsolidatedTemplates([{ slug: FIXTURE_SLUG }])).toEqual([{ slug: FIXTURE_SLUG }])
  })
})

describe('NOINDEXED_TEMPLATES', () => {
  const entries = Object.entries(NOINDEXED_TEMPLATES)

  it('is frozen, and its slugs and paths are derived from it', () => {
    expect(Object.isFrozen(NOINDEXED_TEMPLATES)).toBe(true)
    expect(NOINDEXED_TEMPLATE_SLUGS).toEqual(Object.keys(NOINDEXED_TEMPLATES))
    for (const slug of NOINDEXED_TEMPLATE_SLUGS) {
      expect(NOINDEXED_TEMPLATE_PATHS).toContain(`/templates/${slug}`)
      expect(SITEMAP_EXCLUDE_PATTERNS).toContain(`/templates/${slug}`)
    }
  })

  it.each(entries)('%s is approved and logged', (slug, entry) => {
    expect(Object.isFrozen(entry)).toBe(true)
    expect(slug).toMatch(/^[a-z0-9][a-z0-9-]*$/)
    // 'item 9' or 'item 11' of the Owner's list, or the owner's decisions of
    // 26 Nov 2026 (the translated skeletons, SEO report P0-1).
    expect(['item 9', 'item 11', OWNER_SWEEP_APPROVAL], 'the approval behind it').toContain(entry.approval)
    expect(entry.decision).toMatch(/^docs\/seo\/decision-log\/\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/)
    const decisionPath = join(repoRoot, entry.decision)
    expect(existsSync(decisionPath), entry.decision).toBe(true)
    expect(readFileSync(decisionPath, 'utf8'), `${entry.decision} records /templates/${slug}`).toContain(`/templates/${slug}`)
  })

  it.each(entries)('%s stays live, out of the sitemap and crawlable', (slug) => {
    const path = `/templates/${slug}`
    expect(isNoindexedTemplateSlug(slug)).toBe(true)
    expect(existsSync(join(clientRoot, `data/templates/content/${slug}.json`)), 'its page stays live').toBe(true)
    expect(templatePageRobots({ template: listedTemplate(slug), unavailable: false })).toBe('noindex, follow')
    expect(pathIsInSitemapExclude(path)).toBe(true)
    expect(pathIsIndexableMarketingRoute(path)).toBe(false)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).not.toContain(path)
    // A page that goes entirely is a 301 or a 410, never a noindex.
    expect(RETIRED_MARKETING_PATHS).not.toContain(path)
    expect(Object.keys(LEGACY_MARKETING_REDIRECTS)).not.toContain(path)
    // A crawler that cannot fetch the URL never reads the noindex.
    expect(pathIsDisallowedByProductionRobots(path)).toBe(false)
    expect(canonicalMarketingLocation(new URL(`https://formy.co.il${path}/?ref=internal`))).toBe(path)
  })
})

describe('the audit records behind NOINDEXED_TEMPLATES', () => {
  const audit = JSON.parse(readFileSync(verdictsJsonPath, 'utf8'))
  const templateRecords = new Map<string, any>(audit.pages
    .filter((page: any) => page.family === 'templates')
    .map((page: any) => [page.path, page]))

  it.each(NOINDEXED_TEMPLATE_SLUGS)('%s carries out a noindex verdict of the audit', (slug) => {
    expect(templateRecords.get(`/templates/${slug}`)?.verdict).toBe('noindex')
  })

  it('lists every template whose noindex verdict the audit marks done', () => {
    const done = [...templateRecords.values()]
      .filter((page) => page.verdict === 'noindex' && page.status === 'done')
      .map((page) => page.path)
    expect(done.filter((path) => !NOINDEXED_TEMPLATE_PATHS.includes(path))).toEqual([])
  })
})
