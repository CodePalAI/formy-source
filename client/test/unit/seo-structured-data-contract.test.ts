import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  FORMY_BRAND_ALTERNATE_NAMES,
  FORMY_LEGAL_NAME,
  FORMY_ORGANIZATION_COUNTRY,
  FORMY_ORGANIZATION_DESCRIPTION,
  FORMY_PARENT_ORGANIZATION,
  buildGlobalJsonLdGraph,
  parseOrganizationSameAs,
  resolveOrganizationLogoUrl,
} from '../../lib/seo/global-jsonld.js'
import {
  BRAND,
  DESKTOP_DESCRIPTION_BUDGET,
  DESKTOP_TITLE_BUDGET,
  GOV_FORM_INTENT_MODIFIERS,
  SEO_GOV_FORM_ANCHOR_YEAR,
  SERP_FEATURE_STATUS,
  TEMPLATE_TITLE_QUALIFIER,
  auditDescription,
  auditGovFormTitle,
  auditTitle,
  buildBreadcrumbListJsonLd,
  deriveTemplateDescription,
  deriveTemplateTitle,
  findDanglingIdReferences,
  hasIntentModifier,
  renderTitleWithBrand,
  validateBreadcrumbList,
  validateOrganizationNode,
  validateWebSiteNode,
  yearTokens,
} from '../../lib/seo/serp-appearance.js'
import { GOV_FORM_SOURCES } from '../../data/seo/gov-form-sources.js'
import templatePageFallbacks, { localizeTemplateForLocale, getTemplatePageFallback, ownTemplateContentHe as templateContent } from '../support/template-content.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { blogPosts } from '../../data/seo/blog-posts.js'

const ORIGIN = 'https://formy.co.il'

const buildDefault = () =>
  buildGlobalJsonLdGraph({
    origin: ORIGIN,
    appName: 'Formy',
    organizationLogo: '/img/logo.png',
    organizationSameAs: ['https://www.youtube.com/@formyil'],
  })

const nodeById = (graph: any, id: string) =>
  graph['@graph'].find((node: any) => node['@id'] === id)

describe('global structured-data contract', () => {
  it('returns null without an origin so no origin-less node is emitted', () => {
    expect(buildGlobalJsonLdGraph({ origin: '' })).toBeNull()
    expect(buildGlobalJsonLdGraph({})).toBeNull()
  })

  it('tolerates a trailing slash on the origin', () => {
    const graph = buildGlobalJsonLdGraph({ origin: `${ORIGIN}/` })!
    expect(nodeById(graph, `${ORIGIN}/#organization`)).toBeTruthy()
    expect(nodeById(graph, `${ORIGIN}/#website`)).toBeTruthy()
  })

  it('serializes to valid JSON with a schema.org @context', () => {
    const graph = buildDefault()!
    expect(graph['@context']).toBe('https://schema.org')
    expect(() => JSON.parse(JSON.stringify(graph))).not.toThrow()
  })

  // The whole point of this contract: ~15 page-level JSON-LD blocks reference
  // these two @id nodes (templates/[slug].vue, blog/[slug].vue, the legal
  // pages, the homepage SoftwareApplication provider). They must always exist.
  it('defines the #organization and #website nodes other pages reference by @id', () => {
    const graph = buildDefault()!
    const org = nodeById(graph, `${ORIGIN}/#organization`)
    const site = nodeById(graph, `${ORIGIN}/#website`)

    expect(org['@type']).toBe('Organization')
    expect(org.name).toBe('Formy')
    expect(org.url).toBe(`${ORIGIN}/`)
    expect(org.description).toBe(FORMY_ORGANIZATION_DESCRIPTION)
    expect(org.logo['@id']).toBe(`${ORIGIN}/#organization-logo`)
    expect(org.image['@id']).toBe(`${ORIGIN}/#organization-logo`)

    expect(site['@type']).toBe('WebSite')
    expect(site.inLanguage).toBe('he-IL')
  })

  // Brand-defense (SEO task 18): the Hebrew transliteration 'פורמי' must be
  // bound to the same entity as the Latin 'Formy' so Google ranks our home page
  // for both writing systems and shows the right site name. alternateName lives
  // on BOTH the Organization (entity disambiguation) and the WebSite (site-name
  // feature); legalName carries the operating company.
  it('emits the Hebrew brand alternateName + legalName on the Organization and WebSite', () => {
    const graph = buildDefault()!
    const org = nodeById(graph, `${ORIGIN}/#organization`)
    const site = nodeById(graph, `${ORIGIN}/#website`)

    expect(FORMY_BRAND_ALTERNATE_NAMES).toContain('פורמי')
    expect(org.alternateName).toBe('פורמי')
    expect(site.alternateName).toBe('פורמי')
    expect(org.legalName).toBe(FORMY_LEGAL_NAME)
    // legalName is the operator, never duplicates the brand name.
    expect(org.legalName).not.toBe(org.name)
  })

  // CodePal is an Israeli business, so the entity itself carries an
  // addressCountry — a different claim from `areaServed` (who we sell to) and
  // the one that keeps the brand from being confused with a foreign "Formy".
  it('places the operating entity in Israel via address.addressCountry', () => {
    const graph = buildDefault()!
    const org = nodeById(graph, `${ORIGIN}/#organization`)

    expect(FORMY_ORGANIZATION_COUNTRY).toBe('IL')
    expect(org.address).toEqual({
      '@type': 'PostalAddress',
      streetAddress: 'Hoshen 10',
      addressLocality: 'Ness Ziona',
      postalCode: '7403766',
      addressCountry: 'IL',
    })
    // The עוסק מורשה number /about discloses (Consumer Protection Law §14ג).
    expect(org.vatID).toBe('205666134')
    // areaServed stays a separate signal and must not be collapsed into it.
    expect(org.areaServed).toEqual({ '@type': 'Country', name: 'IL' })
  })

  // Formy is a product of CodePal, at its own site: the website Meta verified
  // CodePal with. An inline node, so no `@id` can dangle.
  it('names CodePal at codepal.ai as the parentOrganization', () => {
    const graph = buildDefault()!
    const org = nodeById(graph, `${ORIGIN}/#organization`)

    // The brand Meta verified (CodePal); legalName is its registered name, CodePal.AI.
    expect(FORMY_PARENT_ORGANIZATION).toEqual({ '@type': 'Organization', name: 'CodePal', url: 'https://codepal.ai/' })
    expect(FORMY_LEGAL_NAME).toBe('CodePal.AI')
    expect(org.parentOrganization).toEqual(FORMY_PARENT_ORGANIZATION)
    expect(org.parentOrganization).not.toBe(FORMY_PARENT_ORGANIZATION)
    expect(findDanglingIdReferences(graph)).toEqual([])
  })

  it('omits alternateName/legalName/parentOrganization when explicitly cleared', () => {
    const graph = buildGlobalJsonLdGraph({
      origin: ORIGIN,
      alternateName: [],
      legalName: '',
      parentOrganization: null,
    })!
    const org = nodeById(graph, `${ORIGIN}/#organization`)
    const site = nodeById(graph, `${ORIGIN}/#website`)
    expect(org).not.toHaveProperty('alternateName')
    expect(org).not.toHaveProperty('legalName')
    expect(org).not.toHaveProperty('parentOrganization')
    expect(site).not.toHaveProperty('alternateName')
  })

  it('links the WebSite to the Organization as publisher by @id', () => {
    const graph = buildDefault()!
    const site = nodeById(graph, `${ORIGIN}/#website`)
    expect(site.publisher['@id']).toBe(`${ORIGIN}/#organization`)
  })

  it('exposes a SearchAction sitelinks-search target on the origin', () => {
    const graph = buildDefault()!
    const site = nodeById(graph, `${ORIGIN}/#website`)
    const action = site.potentialAction

    expect(action['@type']).toBe('SearchAction')
    expect(action.target).toBe(`${ORIGIN}/templates?search={search_term_string}`)
    expect(action['query-input']).toBe('required name=search_term_string')
  })

  it('omits sameAs when no profiles are configured and includes it otherwise', () => {
    const withProfiles = buildDefault()!
    expect(nodeById(withProfiles, `${ORIGIN}/#organization`).sameAs).toEqual([
      'https://www.youtube.com/@formyil',
    ])

    const withoutProfiles = buildGlobalJsonLdGraph({ origin: ORIGIN })!
    expect(nodeById(withoutProfiles, `${ORIGIN}/#organization`)).not.toHaveProperty('sameAs')
  })

  it('resolves the organization logo to an absolute URL', () => {
    expect(resolveOrganizationLogoUrl('/img/logo.png', ORIGIN)).toBe(`${ORIGIN}/img/logo.png`)
    expect(resolveOrganizationLogoUrl('https://cdn.example/logo.png', ORIGIN)).toBe(
      'https://cdn.example/logo.png',
    )
    expect(resolveOrganizationLogoUrl('', ORIGIN)).toBe(`${ORIGIN}/img/logo.png`)
  })

  it('parses the comma-separated organizationSameAs config defensively', () => {
    expect(parseOrganizationSameAs(' a , , b ,c ')).toEqual(['a', 'b', 'c'])
    expect(parseOrganizationSameAs('')).toEqual([])
    expect(parseOrganizationSameAs(undefined)).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// SERP-appearance contract (SEO-035) — guards the structured-data + title
// levers that STILL render in Google Search (2026), so a refactor can't
// silently break the desktop/mobile CTR surface. See lib/seo/serp-appearance.js
// for the dated SERP-feature status this encodes.
// ---------------------------------------------------------------------------

describe('global JSON-LD graph @id integrity', () => {
  const graph = buildDefault()!

  it('has no dangling @id references (every reference resolves to a declared node)', () => {
    expect(findDanglingIdReferences(graph)).toEqual([])
  })

  it('keeps the Organization node eligible for the Organization rich result / site name', () => {
    const org = nodeById(graph, `${ORIGIN}/#organization`)
    expect(validateOrganizationNode(org)).toEqual([])
  })

  it('keeps the WebSite node valid (powers the site-name SERP feature)', () => {
    const site = nodeById(graph, `${ORIGIN}/#website`)
    expect(validateWebSiteNode(site)).toEqual([])
  })
})

describe('BreadcrumbList builder — the one rich result Google still renders', () => {
  const ORIGIN_URL = 'https://formy.co.il'
  const CURRENT = `${ORIGIN_URL}/templates/form-101`

  it('returns null when there is nothing to emit (never ships an empty crumb)', () => {
    expect(buildBreadcrumbListJsonLd([], { origin: ORIGIN_URL })).toBeNull()
    expect(buildBreadcrumbListJsonLd(undefined as any, { origin: ORIGIN_URL })).toBeNull()
  })

  it('builds a Google-valid BreadcrumbList with sequential positions and absolute item URLs', () => {
    const node = buildBreadcrumbListJsonLd(
      [
        { name: 'בית', url: '/' },
        { name: 'תבניות', url: '/templates' },
        { name: 'טופס 101' },
      ],
      { origin: ORIGIN_URL, currentUrl: CURRENT },
    )!

    expect(node['@type']).toBe('BreadcrumbList')
    expect(validateBreadcrumbList(node)).toEqual([])
    expect(node.itemListElement.map((i: any) => i.position)).toEqual([1, 2, 3])
    // relative crumb URLs are absolutized against the origin
    expect(node.itemListElement[0].item).toBe(`${ORIGIN_URL}/`)
    expect(node.itemListElement[1].item).toBe(`${ORIGIN_URL}/templates`)
    // the last crumb (current page) falls back to the canonical URL
    expect(node.itemListElement[2].item).toBe(CURRENT)
  })

  it('flags an intermediate crumb that is missing its item URL (Google requires it)', () => {
    const node = buildBreadcrumbListJsonLd(
      [{ name: 'בית' }, { name: 'טופס 101' }],
      { origin: ORIGIN_URL, currentUrl: CURRENT },
    )!
    // first crumb is intermediate and has neither url nor canonical fallback
    expect(validateBreadcrumbList(node)).toContain('item 0: intermediate crumb missing item URL')
  })
})

describe('desktop title-link integrity across indexable sources', () => {
  // The GSC impression mass: templates + solutions + comparisons + blog posts.
  const titles = [
    ...Object.entries(templatePageFallbacks).map(([slug, t]: [string, any]) => ({
      kind: 'template',
      slug,
      title: t.seo_title,
    })),
    ...solutionPages.map((p: any) => ({ kind: 'solution', slug: p.slug, title: p.metaTitle })),
    ...comparisonPages.map((p: any) => ({ kind: 'compare', slug: p.slug, title: p.metaTitle })),
    ...blogPosts.map((p: any) => ({ kind: 'blog', slug: p.slug, title: p.metaTitle })),
  ].filter((row) => row.title)

  it('scans a meaningful population of indexable titles', () => {
    expect(titles.length).toBeGreaterThan(60)
  })

  it('ships no structurally broken titles (Latin-only, brand-dup, or non-terminal brand)', () => {
    const broken = titles
      .map((row) => ({ ...row, problems: auditTitle(row.title, BRAND) }))
      .filter((row) => row.problems.length > 0)
      .map((row) => `[${row.kind}] ${row.slug}: ${row.problems.join('; ')}`)

    expect(broken).toEqual([])
  })

  it('keeps the brand terminal so desktop truncation only ever clips the brand', () => {
    for (const row of titles) {
      const rendered = renderTitleWithBrand(row.title, BRAND)
      expect(rendered.trim().endsWith(BRAND), `${row.kind}/${row.slug}: "${rendered}"`).toBe(true)
    }
  })

  // GEN-CTRPASS. The description budget below has been guarded across every
  // indexable source for a while; titles were only guarded structurally
  // (Latin-only / brand duplication / brand position), never for width. The
  // asymmetry was not theoretical: a sweep on 2026-08-15 found eight rendered
  // titles over the desktop budget, the worst at 66 characters, including
  // /blog/digital-stamp-guide — a page that converts at 3.5% and was losing the
  // tail of its own snippet. Measured on the RENDERED title because that is what
  // the SERP shows, and clipping there costs the differentiator the title was
  // rewritten to carry in the first place.
  it('ships no title that overflows the desktop title budget', () => {
    const over = titles
      .map((row) => ({ ...row, rendered: renderTitleWithBrand(row.title, BRAND) }))
      .filter((row) => row.rendered.length > DESKTOP_TITLE_BUDGET)
      .map((row) => `[${row.kind}] ${row.slug}: ${row.rendered.length} > ${DESKTOP_TITLE_BUDGET} — "${row.rendered}"`)

    expect(over).toEqual([])
  })
})

describe('desktop meta-description budget across indexable sources', () => {
  // The SERP snippet body. Google truncates the meta description around ~160
  // chars on desktop (fewer on mobile), cutting off the tail — and with it the
  // value hook / CTA that earns the click. A page-1 result with a truncated,
  // hook-less snippet is the classic "ranks but nobody clicks" CTR leak (Row 83).
  // This guards every curated description surface (blog/solution/compare meta +
  // the local template records (`fallback`) the title sweep above already trusts) so a
  // future edit can't silently push a snippet back over the desktop budget.
  const descriptions = [
    ...Object.entries(templatePageFallbacks).map(([slug, t]: [string, any]) => ({
      kind: 'template',
      slug,
      description: t.seo_description,
    })),
    // A template page renders its Hebrew layer's description when it has one
    // (template-localization.js), so that layer is read as well.
    ...Object.entries(templateContent as Record<string, any>).map(([slug, t]: [string, any]) => ({
      kind: 'template-he',
      slug,
      description: t?.seo_description,
    })),
    ...solutionPages.map((p: any) => ({ kind: 'solution', slug: p.slug, description: p.metaDescription })),
    ...comparisonPages.map((p: any) => ({ kind: 'compare', slug: p.slug, description: p.metaDescription })),
    ...blogPosts.map((p: any) => ({ kind: 'blog', slug: p.slug, description: p.metaDescription })),
  ].filter((row) => row.description)

  it('scans a meaningful population of indexable descriptions', () => {
    expect(descriptions.length).toBeGreaterThan(60)
  })

  it('ships no description that overflows the desktop snippet budget', () => {
    const broken = descriptions
      .map((row) => ({ ...row, problems: auditDescription(row.description, DESKTOP_DESCRIPTION_BUDGET) }))
      .filter((row) => row.problems.length > 0)
      .map((row) => `[${row.kind}] ${row.slug}: ${row.problems.join('; ')}`)

    expect(broken).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Fallback template meta (SEO-043) — ~half of all template pages have no
// curated seo_title/seo_description and fall through to deriveTemplateTitle /
// deriveTemplateDescription. These guard that the auto-derived baseline matches
// Hebrew intent, never overflows the SERP budgets, and is pure enrichment.
// ---------------------------------------------------------------------------

describe('fallback template title derivation (SEO-043)', () => {
  it('appends the Hebrew language qualifier when it is absent and fits the budget', () => {
    expect(deriveTemplateTitle('תבנית לטופס משוב לקוח')).toBe('תבנית לטופס משוב לקוח בעברית')
  })

  it('never duplicates the qualifier when the name already contains it', () => {
    const name = 'טופס בקשת תור דיגיטלי בעברית'
    expect(deriveTemplateTitle(name)).toBe(name)
  })

  it('leaves the bare name when adding the qualifier would overflow the desktop budget', () => {
    // 50 Hebrew chars: name + qualifier + brand suffix would exceed 60.
    const longName = 'תבנית לטופס ארוך מאוד שלא נשאר בו מקום לתוספת כלשהי בכלל'
    expect(deriveTemplateTitle(longName)).toBe(longName)
  })

  it('is empty-safe', () => {
    expect(deriveTemplateTitle('')).toBe('')
    expect(deriveTemplateTitle(undefined as any)).toBe('')
    expect(deriveTemplateTitle(null as any)).toBe('')
  })
})

describe('fallback template description derivation (SEO-043)', () => {
  it('appends the online/free CTA when the description lacks that intent and fits', () => {
    const sd = 'אפשרו ללקוחות לעדכן פרטי קשר וכתובת בטופס ברור.'
    const out = deriveTemplateDescription(sd)
    expect(out.startsWith(sd)).toBe(true)
    expect(out).toContain('אונליין')
    expect(out.length).toBeLessThanOrEqual(DESKTOP_DESCRIPTION_BUDGET)
  })

  it('does not re-append the CTA when the description already signals free/online intent', () => {
    const sd = 'צרו טופס אונליין בחינם בעברית בלי התקנה.'
    expect(deriveTemplateDescription(sd)).toBe(sd)
  })

  it('is empty-safe', () => {
    expect(deriveTemplateDescription('')).toBe('')
    expect(deriveTemplateDescription(undefined as any)).toBe('')
  })
})

describe('auditDescription — the snippet-budget contract (Row 83)', () => {
  it('flags an empty description', () => {
    expect(auditDescription('')).toEqual(['empty description'])
    expect(auditDescription(undefined as any)).toEqual(['empty description'])
  })

  it('passes a description at or under the desktop budget', () => {
    expect(auditDescription('א'.repeat(DESKTOP_DESCRIPTION_BUDGET))).toEqual([])
    expect(auditDescription('טופס 101 להדפסה 2026: מילוי מקוון, חתימה והגשה למעסיק.')).toEqual([])
  })

  it('flags a description over the desktop budget (Google truncates the value hook)', () => {
    const problems = auditDescription('א'.repeat(DESKTOP_DESCRIPTION_BUDGET + 1))
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(`> ${DESKTOP_DESCRIPTION_BUDGET}`)
  })
})

describe('live template catalog — every fallback meta stays inside the SERP budgets', () => {
  const HEBREW = /[\u0590-\u05FF]/
  // Two templates from the old runtime catalogues have no seo_title, and their
  // names run past the desktop budget once the brand is appended. This sweep
  // read only content.he.json until each template moved to its own content
  // file, so it never saw them. The move kept every page's HTML unchanged, so
  // production still serves both long titles; each template's SEO pass fixes
  // its own. Delete an entry once its title fits: the last test here insists.
  const KNOWN_OVER_BUDGET_TITLES = new Set([
    'game-partner-inquiry-form-template',
    'graduation-rsvp-guest-registration-template',
  ])
  const entries = Object.entries(templateContent as Record<string, any>).filter(
    ([, t]) => t && typeof t === 'object' && t.name,
  )
  const fallbackEntries = entries.filter(([, t]) => !t.seo_title)
  const renderedFallbackTitle = (t: any) => renderTitleWithBrand(deriveTemplateTitle(t.name), BRAND)

  it('exercises a meaningful population of fallback template pages', () => {
    expect(fallbackEntries.length).toBeGreaterThan(20)
  })

  it('renders every fallback title (chunk + brand) within the desktop title budget, Hebrew-led', () => {
    const broken: string[] = []
    for (const [slug, t] of fallbackEntries) {
      const chunk = deriveTemplateTitle(t.name)
      const rendered = renderedFallbackTitle(t)
      if (rendered.length > DESKTOP_TITLE_BUDGET && !KNOWN_OVER_BUDGET_TITLES.has(slug)) {
        broken.push(`${slug}: ${rendered.length} > ${DESKTOP_TITLE_BUDGET} ("${rendered}")`)
      }
      if (!HEBREW.test(chunk)) broken.push(`${slug}: not Hebrew-led`)
      if (auditTitle(chunk, BRAND).length > 0) broken.push(`${slug}: ${auditTitle(chunk, BRAND).join('; ')}`)
    }
    expect(broken).toEqual([])
  })

  it('keeps every fallback description within the desktop description budget', () => {
    const broken: string[] = []
    for (const [slug, t] of fallbackEntries) {
      const desc = deriveTemplateDescription(t.short_description)
      if (desc && desc.length > DESKTOP_DESCRIPTION_BUDGET) broken.push(`${slug}: ${desc.length} > ${DESKTOP_DESCRIPTION_BUDGET}`)
    }
    expect(broken).toEqual([])
  })

  it('enriches the bulk of fallback titles with the Hebrew qualifier (not a no-op pass)', () => {
    const enriched = fallbackEntries.filter(([, t]) => deriveTemplateTitle(t.name).includes(TEMPLATE_TITLE_QUALIFIER))
    // The vast majority of names are short enough to gain the qualifier.
    expect(enriched.length).toBeGreaterThan(fallbackEntries.length * 0.8)
  })

  it('keeps only titles that are still over budget among the known exceptions', () => {
    const fixed = [...KNOWN_OVER_BUDGET_TITLES].filter((slug) => {
      const t = (templateContent as Record<string, any>)[slug]
      return !t?.name || t.seo_title || renderedFallbackTitle(t).length <= DESKTOP_TITLE_BUDGET
    })
    expect(fixed, 'these titles fit now: delete them from KNOWN_OVER_BUDGET_TITLES').toEqual([])
  })
})

describe('SERP feature status reflects the verified 2026 reality', () => {
  it('marks the live levers live and the retired features retired', () => {
    expect(SERP_FEATURE_STATUS.breadcrumb).toBe('live')
    expect(SERP_FEATURE_STATUS.organization).toBe('live')
    expect(SERP_FEATURE_STATUS.siteName).toBe('live')
    // FAQ/HowTo/sitelinks-searchbox no longer render — kept inert, never a lever.
    expect(SERP_FEATURE_STATUS.faqPage).toMatch(/^removed/)
    expect(SERP_FEATURE_STATUS.howTo).toMatch(/^removed/)
    expect(SERP_FEATURE_STATUS.sitelinksSearchbox).toMatch(/^removed/)
  })
})

// ───────────────────────────────────────────────────────────────────────────
// GOV-FORM TITLES — annual year/intent modifiers and evergreen preparation
// ───────────────────────────────────────────────────────────────────────────
// Israeli searchers append a tax year (2026/2025) and an intent modifier
// (להדפסה / להורדה / מקוון / PDF / דיגיטלי) to gov-form queries. A page-1 title
// that drops either loses the click (GSC "טופס 101 להורדה 2026" 38 imp @ 7.8,
// 0% CTR). Dates remain authored evidence, not an automatic freshness claim.
// Forms 101, 119 and 135 deliberately have year-neutral titles.
describe('government template title conventions', () => {
  const anchor = SEO_GOV_FORM_ANCHOR_YEAR
  const govTemplateSlugs = Object.keys(GOV_FORM_SOURCES)
  const govTemplateTitles = Object.fromEntries(govTemplateSlugs.map(slug => [
    slug,
    localizeTemplateForLocale({ slug, ...getTemplatePageFallback(slug) }, 'he')?.seo_title,
  ]))
  const evergreenGovTemplates = new Set(['form-101', 'form-119', 'form-135', 'form-1345'])
  const annualGovTemplates = govTemplateSlugs.filter(
    slug => GOV_FORM_SOURCES[slug].taxYearForm && !evergreenGovTemplates.has(slug),
  )
  const nonAnnualGovTemplates = govTemplateSlugs.filter((slug) => !GOV_FORM_SOURCES[slug].taxYearForm)
  const govExplainers = blogPosts.filter((post) => post.category === 'טפסים ממשלתיים')

  it('auditGovFormTitle flags a missing/stale/future year and a missing modifier', () => {
    expect(auditGovFormTitle('טופס 101 להדפסה 2026 PDF | מקוון', { currentYear: 2026 })).toEqual([])
    // reporting year (anchor−1) is inside the accepted window
    expect(auditGovFormTitle('טופס 1346 לשנת 2025 — PDF להורדה', { currentYear: 2026 })).toEqual([])
    expect(auditGovFormTitle('טופס 101 להדפסה מקוון', { currentYear: 2026 })).toContain(
      'missing tax-year token (searchers append 2026/2025)',
    )
    expect(
      auditGovFormTitle('טופס 101 לשנת 2026 הסבר', { currentYear: 2026 }).some((p) => p.startsWith('missing intent modifier')),
    ).toBe(true)
    expect(
      auditGovFormTitle('טופס 101 להדפסה 2024 מקוון', { currentYear: 2026 }).some((p) => p.includes('stale tax year 2024')),
    ).toBe(true)
    expect(
      auditGovFormTitle('טופס 101 להדפסה 2030 מקוון', { currentYear: 2026 }).some((p) => p.includes('future tax year 2030')),
    ).toBe(true)
  })

  it('every government template resolves a nonempty, structurally valid localized title', () => {
    for (const slug of govTemplateSlugs) {
      const title = govTemplateTitles[slug]
      expect(title, `${slug} seo_title present`).toBeTruthy()
      expect(auditTitle(title), `${slug}: ${title}`).toEqual([])
    }
  })

  it('government form titles retain an intent modifier, apart from the preparation guide', () => {
    const offenders: string[] = []
    for (const slug of govTemplateSlugs.filter(slug => slug !== 'form-135')) {
      const title = govTemplateTitles[slug]
      if (!title) offenders.push(`${slug}: no seo_title`)
      else if (!hasIntentModifier(title)) offenders.push(`${slug}: "${title}"`)
    }
    expect(offenders, `missing modifier: one of ${GOV_FORM_INTENT_MODIFIERS.join(' / ')}`).toEqual([])
  })

  it('keeps Form 101 evergreen rather than claiming annual validity from the clock', () => {
    const title = govTemplateTitles['form-101']
    expect(title).toBeTruthy()
    expect(hasIntentModifier(title)).toBe(true)
    expect(yearTokens(title)).toEqual([])
  })

  // The 2026-11 helpful content audit (SE-9): the form is the 11.2024 edition,
  // with no tax year printed, and the page gives each year's point value apart.
  it('keeps the Form 119 title year-neutral, like the form itself', () => {
    const title = govTemplateTitles['form-119']
    expect(title).toBeTruthy()
    expect(hasIntentModifier(title)).toBe(true)
    expect(yearTokens(title)).toEqual([])
  })

  // Batch A2 of the helpful content program: one Form 1345 edition (10.2021)
  // serves every tax year, so a year in the title would have no basis.
  it('keeps the Form 1345 title year-neutral, like the form itself', () => {
    const title = govTemplateTitles['form-1345']
    expect(title).toBeTruthy()
    expect(hasIntentModifier(title)).toBe(true)
    expect(yearTokens(title)).toEqual([])
  })

  it('keeps Form 135 as an evergreen preparation guide with inherited metadata', () => {
    const title = govTemplateTitles['form-135']
    expect(title).toBe(getTemplatePageFallback('form-135').seo_title)
    expect(title).toContain('מדריך ושאלון הכנה')
    expect(yearTokens(title)).toEqual([])
  })

  it.each(annualGovTemplates)(
    'annual gov template %s matches the authored review window',
    (slug) => {
      const title = govTemplateTitles[slug]
      expect(title, `${slug} seo_title present`).toBeTruthy()
      // compliant at the anchor year (year-in-window + modifier + structural rules)
      expect(auditGovFormTitle(title, { currentYear: anchor }), title).toEqual([])
      expect(auditGovFormTitle(title, { currentYear: anchor + 2 }).some(problem => problem.startsWith('stale tax year'))).toBe(true)
    },
  )

  it.each(nonAnnualGovTemplates)('non-annual gov template %s hardcodes no out-of-window year', (slug) => {
    const title = govTemplateTitles[slug]
    expect(title, `${slug} seo_title present`).toBeTruthy()
    for (const year of yearTokens(title)) {
      expect(year, `${slug}: ${title}`).toBeGreaterThanOrEqual(anchor - 1)
      expect(year).toBeLessThanOrEqual(anchor)
    }
  })

  // The 2026-11 helpful content audit (SE-9): form 119 is the year-neutral
  // 11.2024 edition, so a year in its explainer's title promised what the form lacks.
  it('the form-119 explainer title carries no year, because the form has none', () => {
    const post = blogPosts.find((p) => p.slug === 'form-119-explained')
    expect(post).toBeTruthy()
    expect(yearTokens(post!.metaTitle)).toEqual([])
  })

  it('gov-form explainer titles match the authored review window', () => {
    for (const post of govExplainers) {
      const years = yearTokens(post.metaTitle)
      for (const year of years) {
        expect(year, `${post.slug}: ${post.metaTitle}`).toBeGreaterThanOrEqual(anchor - 1)
        expect(year).toBeLessThanOrEqual(anchor)
      }
    }
  })
})

// ───────────────────────────────────────────────────────────────────────────
// INLINE .vue SEO SNIPPET BUDGET — the surface the data-file sweeps above miss
// ───────────────────────────────────────────────────────────────────────────
// The title + description sweeps above guard the DATA-driven pages (template
// local template records (`fallback`), blog, solutions, comparisons). But the /tools/* utility pages,
// the feature pages, and a couple of template HUB pages (israeli-government-
// forms, survey-templates) set their meta INLINE inside the .vue via
//   const seoTitle = computed(() => `…`)   /   const seoDescription = '…'
// Nothing guarded that surface, so the whole /tools family silently drifted to
// 162–396 chars — over the ≤160 desktop budget the data pages are held to — and
// their SERP snippets truncated mid-sentence (the classic "ranks but nobody
// clicks" CTR leak). This block scans the .vue source for those inline literals
// and holds them to the SAME contract, so the inline money pages can't regress.
describe('inline .vue SEO snippet budget (tools + features + hub pages)', () => {
  const pagesDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../pages')

  const walkVue = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = resolve(dir, name)
      if (statSync(p).isDirectory()) return walkVue(p)
      return name.endsWith('.vue') ? [p] : []
    })

  // Pull the string literal out of either
  //   const <name> = computed(() => `…`|'…'|"…")   or   const <name> = `…`|'…'|"…"
  // Runtime `${…}` interpolations (the brand, a count) collapse to a short
  // placeholder so we measure the descriptive copy, not the runtime value.
  const extractInlineLiteralRaw = (src: string, varName: string): string | null => {
    const patterns = [
      new RegExp(`const\\s+${varName}\\s*=\\s*computed\\(\\(\\)\\s*=>\\s*\`([\\s\\S]*?)\`\\s*\\)`),
      new RegExp(`const\\s+${varName}\\s*=\\s*computed\\(\\(\\)\\s*=>\\s*'([\\s\\S]*?)'\\s*\\)`),
      new RegExp(`const\\s+${varName}\\s*=\\s*computed\\(\\(\\)\\s*=>\\s*"([\\s\\S]*?)"\\s*\\)`),
      new RegExp(`const\\s+${varName}\\s*=\\s*\`([\\s\\S]*?)\``),
      new RegExp(`const\\s+${varName}\\s*=\\s*'([\\s\\S]*?)'`),
      new RegExp(`const\\s+${varName}\\s*=\\s*"([\\s\\S]*?)"`),
    ]
    for (const re of patterns) {
      const m = re.exec(src)
      if (m) return m[1]
    }
    return null
  }

  const extractInlineLiteral = (src: string, varName: string): string | null => {
    const raw = extractInlineLiteralRaw(src, varName)
    return raw === null ? null : raw.replace(/\$\{[^}]*\}/g, 'Formy')
  }

  // Titles need a stricter reader than descriptions. `${…}` cannot be collapsed
  // to the brand here: `${t('pricing.seo_title')} | ${appName}` would read as
  // "Formy | Formy" and be reported as a duplicated-brand violation that does
  // not exist. So resolve only the brand interpolation, and skip any title that
  // still carries an interpolation we cannot evaluate statically.
  const extractInlineTitle = (src: string, varName: string): string | null =>
    resolveBrand(extractInlineLiteralRaw(src, varName))

  // Resolve only the brand interpolation; skip anything still carrying a `${…}`
  // we cannot evaluate statically (e.g. `${t('pricing.seo_title')} | ${appName}`
  // would otherwise read as "Formy | Formy" and be flagged as a duplicated brand
  // that does not exist).
  const resolveBrand = (raw: string | null): string | null => {
    if (raw === null) return null
    const resolved = raw.replace(/\$\{\s*appName(?:\.value)?\s*\}/g, 'Formy')
    return /\$\{/.test(resolved) ? null : resolved
  }

  // A THIRD spelling: some pages skip the `const` entirely and pass literals
  // straight into useOpnSeoMeta({ title: () => `…`, description: '…' }). That is
  // how /tools/firearms-documents-checklist shipped a 62-char title and a
  // 224-char description while this guard reported clean. Only read these for
  // static marketing pages — app pages (login, admin, forms/*) are noindex, and
  // dynamic [slug] pages get their meta from data that other suites already
  // audit.
  const MARKETING_DIRS = /^(tools|features|solutions|compare|blog)\//
  const extractSeoMetaCall = (src: string, key: string): string | null => {
    const start = src.search(/use(?:Opn)?SeoMeta\(\{/)
    if (start === -1) return null
    const block = src.slice(start)
    const patterns = [
      new RegExp(`\\n\\s*${key}:\\s*\\(\\)\\s*=>\\s*\`([\\s\\S]*?)\`\\s*,`),
      new RegExp(`\\n\\s*${key}:\\s*\`([\\s\\S]*?)\`\\s*,`),
      new RegExp(`\\n\\s*${key}:\\s*'((?:[^'\\\\]|\\\\.)*)'\\s*,`),
      new RegExp(`\\n\\s*${key}:\\s*"((?:[^"\\\\]|\\\\.)*)"\\s*,`),
    ]
    for (const re of patterns) {
      const m = re.exec(block)
      if (m) return m[1].replace(/\\'/g, "'").replace(/\\"/g, '"')
    }
    return null
  }

  // The homepage deliberately leads with the brand: it is the target for the
  // navigational "פורמי" query, where the brand IS the keyword.
  const BRAND_LED_TITLE_PAGES = new Set(['index.vue'])

  // /developers is English by design (SEO #32,
  // docs/seo/briefs/developers/_batch-2026-10-17.md): its pages declare the
  // document language themselves, useHead({ htmlAttrs: { lang: 'en' } }), with
  // og:locale en_US, so a Latin title is the right title there. The latin-only
  // rule exists for Hebrew pages, so a page that declares English is exempt from
  // that one rule only; the terminal-brand, duplicate-brand and desktop-budget
  // rules still apply to it.
  const DECLARES_ENGLISH_DOCUMENT = /htmlAttrs:\s*\{\s*lang:\s*'en'/
  const LATIN_ONLY_TITLE = 'latin-only title on a Hebrew site (Google will rewrite it)'

  const inlinePages = walkVue(pagesDir)
    .map((file) => {
      const src = readFileSync(file, 'utf8')
      const slug = file.slice(pagesDir.length + 1)
      const isStaticMarketing = MARKETING_DIRS.test(slug) && !slug.includes('[')
      return {
        slug,
        englishDocument: DECLARES_ENGLISH_DOCUMENT.test(src),
        // Hub pages (/solutions, /blog, /compare) name these `meta*` rather than
        // `seo*`. Reading only `seoDescription` is how an over-budget /solutions
        // description shipped green — the guard silently skipped the page.
        description:
          extractInlineLiteral(src, 'seoDescription') ??
          extractInlineLiteral(src, 'metaDescription') ??
          (isStaticMarketing ? extractSeoMetaCall(src, 'description') : null),
        title:
          extractInlineTitle(src, 'seoTitle') ??
          extractInlineTitle(src, 'metaTitle') ??
          (isStaticMarketing ? resolveBrand(extractSeoMetaCall(src, 'title')) : null),
      }
    })

  const inlineDescriptions = inlinePages.filter((row) => row.description)
  const inlineTitles = inlinePages.filter((row) => row.title)

  it('scans a meaningful population of inline-meta pages (the guard is not a no-op)', () => {
    expect(inlineDescriptions.length).toBeGreaterThan(30)
    expect(inlineTitles.length).toBeGreaterThan(30)
  })

  it('ships no inline description over the desktop snippet budget', () => {
    const broken = inlineDescriptions
      .map((row) => ({ slug: row.slug, problems: auditDescription(row.description!, DESKTOP_DESCRIPTION_BUDGET) }))
      .filter((row) => row.problems.length > 0)
      .map((row) => `${row.slug}: ${row.problems.join('; ')}`)

    expect(broken).toEqual([])
  })

  it('ships no inline title that buries the brand mid-string or blows the budget', () => {
    const broken = inlineTitles
      .filter((row) => !BRAND_LED_TITLE_PAGES.has(row.slug))
      .map((row) => {
        // auditTitle covers the structural rules (brand placement, duplication,
        // latin-only); it does NOT measure length, so check the rendered title
        // — the one Google actually shows — against the desktop budget too.
        const problems = auditTitle(row.title!, BRAND)
          .filter((problem) => !(row.englishDocument && problem === LATIN_ONLY_TITLE))
        const rendered = renderTitleWithBrand(row.title!, BRAND)
        if (rendered.length > DESKTOP_TITLE_BUDGET) {
          problems.push(`rendered title ${rendered.length} > ${DESKTOP_TITLE_BUDGET}`)
        }
        return { slug: row.slug, problems }
      })
      .filter((row) => row.problems.length > 0)
      .map((row) => `${row.slug}: ${row.problems.join('; ')}`)

    expect(broken).toEqual([])
  })

  it('lifts the latin-only title rule only for the pages that declare an English document', () => {
    // Narrow by construction: the /developers family and the one English
    // summary page, /hebrew-form-builder (decision log 2026-11-26).
    expect(inlinePages.filter((row) => row.englishDocument).map((row) => row.slug).sort())
      .toEqual(['developers/[slug].vue', 'developers/index.vue', 'hebrew-form-builder.vue'])
    // The English hub's title is still read and still audited; the exemption is
    // what clears it, not a skipped page.
    const hub = inlineTitles.find((row) => row.slug === 'developers/index.vue')
    expect(hub?.title).toBeTruthy()
    expect(auditTitle(hub!.title!, BRAND)).toContain(LATIN_ONLY_TITLE)
  })
})

// ───────────────────────────────────────────────────────────────────────────
// NO EMPTY application/ld+json SCRIPT TAGS
// ───────────────────────────────────────────────────────────────────────────
// A conditional JSON-LD block must be omitted from the `script` array entirely
// when it has nothing to say. The tempting shorthand
//   innerHTML: computed(() => (cond ? JSON.stringify({…}) : ''))
// still emits the <script type="application/ld+json"> tag — just with an empty
// body — because useHead decides tag existence from the array, not from the
// resolved innerHTML. An empty ld+json body is a hard parse error in Google's
// Rich Results Test and the Schema Markup Validator ("JSON-LD could not be
// parsed"), which devalues the VALID blocks sitting next to it on the page.
//
// This shipped on every /blog/[slug] page: the cluster block emitted an empty
// tag on all posts without a `clusterIndex`. The correct shape is a conditional
// spread that removes the entry, mirroring the BreadcrumbList builder's
// "never ships an empty crumb" rule guarded above.
describe('no page emits an empty application/ld+json tag', () => {
  const pagesDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../pages')

  const walkVuePages = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = resolve(dir, name)
      if (statSync(p).isDirectory()) return walkVuePages(p)
      return name.endsWith('.vue') ? [p] : []
    })

  const pageFiles = walkVuePages(pagesDir)

  it('scans the .vue page tree (the guard is not a no-op)', () => {
    expect(pageFiles.length).toBeGreaterThan(30)
  })

  it('never falls back to an empty string inside an ld+json innerHTML', () => {
    // Matches `: '')` / `: "")` / `: ``)` closing a ternary inside an innerHTML
    // computed — the exact shape that yields an empty <script> body.
    const EMPTY_FALLBACK = /innerHTML:\s*computed\(\(\)\s*=>\s*\([\s\S]*?:\s*(?:''|""|``)\s*\)\s*\)/g

    const offenders = pageFiles
      .map((file) => ({
        slug: file.slice(pagesDir.length + 1),
        hits: (readFileSync(file, 'utf8').match(EMPTY_FALLBACK) || []).length,
      }))
      .filter((row) => row.hits > 0)
      .map((row) => `${row.slug}: ${row.hits} empty-string ld+json fallback(s)`)

    expect(offenders).toEqual([])
  })

  it('gates every conditional ld+json block by omitting the array entry', () => {
    // Each `key: '…-jsonld'` entry that is conditional must be introduced by a
    // spread (`...(cond ? [{`), not by an always-present object literal whose
    // body is conditional.
    const src = readFileSync(resolve(pagesDir, 'blog/[slug].vue'), 'utf8')
    const conditionalKeys = ['blog-post-faq-jsonld', 'blog-post-toc-jsonld', 'blog-post-cluster-jsonld', 'blog-post-howto-jsonld']

    const notSpread = conditionalKeys.filter((key) => {
      const idx = src.indexOf(`key: '${key}'`)
      if (idx === -1) return true
      // Look back a short window for the opening of a conditional spread entry.
      return !/\.\.\.\([\s\S]*\?\s*\[\{\s*$/.test(src.slice(Math.max(0, idx - 260), idx).trimEnd().replace(/\n\s*type:.*$/, ''))
    })

    expect(notSpread).toEqual([])
  })
})
