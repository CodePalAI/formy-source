import { describe, expect, it } from 'vitest'

import { INDEXABLE_STATIC_MARKETING_PATHS } from '../../lib/seo/indexability-contract.js'
import {
  auditResult,
  buildTemplateLinkGraph,
  buildUnderLinked,
  buildUnderLinkedAuthorPages,
  buildUnderLinkedHubs,
  buildUnderLinkedVideoPages,
  HOW_TO_VIDEO_EMBED,
  hubInboundSources,
  buildUnderLinkedMoneyTemplates,
  buildUnderLinkedPriorityTools,
  extractBodyLinks,
  extractHubContentLinks,
  findBrokenLinks,
  findCrawlableRefLinks,
  HUB_CONTENT_LINK_SOURCES,
  industryHubGuideEdges,
  industryHubGuideSlugs,
  linkResolves,
  redirectTarget,
} from '../../scripts/seo/internal-link-audit.mjs'
import { INDUSTRY_HUB_GUIDE_SLUGS, loadIndustryHubGuide } from '../../lib/templates/industry-hub-guide.js'
import { LEGACY_MARKETING_REDIRECTS } from '../../lib/seo/internal-ref.js'
import { howToVideoCatalog } from '../../data/seo/how-to-videos.catalog.js'
import { SITE_NAV_LINKS } from '../../data/site-navigation.js'

// Guards the internal-link graph for indexable marketing landing pages.
// Hard invariants (fail CI): no broken internal links, no orphan pages, and
// every curated "money" template keeps >= 3 distinct inbound contextual sources.
// Under-linking of generic landing pages is a reporting signal, not a gate.
describe('SEO internal-link graph', () => {
  it('audits HTML anchors in descriptions without inventing pages from references', () => {
    const { edges, slugs } = buildTemplateLinkGraph([{
      'prescription-refill-request-form-template': {
        description: `<p>טפסים <a href='/templates/types/pharmacy_forms'>בתי מרקחת</a>
          <a href="https://formy.co.il/solutions/appointment-scheduling?ref=example#book">תור</a>
          <a href="/templates/missing-linked-form-template">חסר</a></p>`,
        related_templates: ['missing-related-form-template'],
      },
    }])
    expect([...slugs]).toEqual(['prescription-refill-request-form-template'])
    expect(findBrokenLinks(edges)).toEqual([
      '/solutions/appointment-scheduling\t(from pages/templates/[slug].vue#prescription-refill-request-form-template)',
      '/templates/missing-linked-form-template\t(from pages/templates/[slug].vue#prescription-refill-request-form-template)',
      '/templates/types/pharmacy_forms\t(from pages/templates/[slug].vue#prescription-refill-request-form-template)',
    ])
  })

  it('uses overlay precedence and the same Hebrew fallback policy as the page', () => {
    const base = {
      inherited: { description: '<a href="/missing-base">טופס</a>' },
      suppressed: { description: '<a href="/missing-base">טופס</a>' },
      translated: { description: '<a href="/missing-base">טופס</a>' },
    }
    const runtime = { translated: { description: '<a href="/pricing">תמחור</a>' } }
    const overrides = {
      inherited: { name: 'ירושה' },
      suppressed: { description: null },
      untranslated: { name: 'אין תוכן בעברית' },
    }
    const fallbacks = {
      inherited: { description: '<p>תבניות <a href="/templates/industries/pharmacy_forms">בית מרקחת</a></p>' },
      suppressed: { description: '<a href="/missing-fallback">תבנית</a>' },
      untranslated: { description: '<a href="/missing-english">English template</a>' },
    }
    expect(buildTemplateLinkGraph([base, runtime, overrides], fallbacks).edges).toEqual([
      { from: 'pages/templates/[slug].vue#inherited', to: '/templates/industries/pharmacy_forms' },
      { from: 'pages/templates/[slug].vue#translated', to: '/pricing' },
    ])
  })

  it('ignores schema paths, comments, external links and self-fragments', () => {
    const { edges } = buildTemplateLinkGraph([{
      'form-135': {
        xpath: ['/html/head/title'],
        description: `<p>קישורים</p>
          <!-- <a href="/solutions/missing-comment">מוסתר</a> -->
          <a data-href="/templates/missing-data">ללא קישור</a>
          <a href="#documents">מסמכים</a>
          <a href="https://formy.co.il/templates/form-135#documents">באותו עמוד</a>
          <a href="https://www.gov.il/he/service/itc135">המקור הרשמי</a>
          <a href="mailto:example@example.test">דוא"ל</a>
          <a href="/templates/form-101/?source=guide&amp;view=all#intro">טופס 101</a>`,
      },
    }])
    expect(edges).toEqual([{ from: 'pages/templates/[slug].vue#form-135', to: '/templates/form-101' }])
    expect(findBrokenLinks(edges)).toEqual([])
  })

  it('surfaces malformed URLs with the template context', () => {
    expect(() => buildTemplateLinkGraph([{
      broken: { description: '<a href="https://[invalid">קישור</a>' },
    }])).toThrow('Invalid template link in broken: https://[invalid')
  })

  it('emits no broken internal links from marketing surfaces', () => {
    expect(auditResult.brokenLinks).toEqual([])
  })

  it('emits no crawlable internal ref variants', () => {
    expect(auditResult.crawlableRefLinks).toEqual([])
  })

  it('detects ref queries on indexable named and literal destinations', () => {
    expect(findCrawlableRefLinks([
      {
        label: 'fixture.vue',
        text: [
          `<NuxtLink :to="{ name: 'pricing', query: { ref: 'feature_final' } }" />`,
          `<NuxtLink :to="{ path: '/features/ai-form-builder', query: { ref: 'related' } }" />`,
        ].join('\n'),
      },
    ])).toHaveLength(2)

    expect(findCrawlableRefLinks([
      {
        label: 'clean.vue',
        text: [
          `<NuxtLink :to="{ name: 'pricing', state: { ref: 'feature_final' } }" />`,
          `<NuxtLink :to="{ name: 'register', query: { ref: 'feature_final' } }" />`,
        ].join('\n'),
      },
    ])).toEqual([])
  })

  it('allows functional ref queries on non-indexable literal app routes', () => {
    expect(findCrawlableRefLinks([{
      label: 'verification.vue',
      text: [
        `return { path: '/verify', query: { ref: submission.submission_id } }`,
        `return { path: "/verify", query: { ref: submission.submission_id } }`,
        `return { path: '/register', query: { ref: 'signup' } }`,
      ].join('\n'),
    }])).toEqual([])
  })

  it('still flags dynamic paths after a non-indexable literal destination', () => {
    expect(findCrawlableRefLinks([{
      label: 'dynamic.vue',
      text: [
        `return { path: '/verify', query: { ref: submission.submission_id } }`,
        `return { path: destination, query: { ref: 'campaign' } }`,
        `return { path: '/verify/' + reference, query: { ref: 'campaign' } }`,
      ].join('\n'),
    }])).toEqual([
      'dynamic.vue:2\t(dynamic:destination)',
      "dynamic.vue:3\t(dynamic:'/verify/' + reference)",
    ])
  })

  it('leaves no orphan landing page (every page has >= 1 inbound internal link)', () => {
    expect(auditResult.orphans).toEqual([])
  })

  it('covers every gated landing family', () => {
    expect(auditResult.featurePages.length).toBeGreaterThan(0)
    expect(auditResult.solutionRoutes.length).toBeGreaterThan(0)
    expect(auditResult.compareRoutes.length).toBeGreaterThan(0)
    expect(auditResult.blogRoutes.length).toBeGreaterThan(0)
    expect(auditResult.toolRoutes.length).toBeGreaterThan(0)
  })

  it('resolves every indexable tool route and rejects unknown tool targets', () => {
    const indexableToolRoutes = INDEXABLE_STATIC_MARKETING_PATHS
      .filter((route) => route.startsWith('/tools/'))
      .sort()

    expect([...auditResult.toolRoutes].sort()).toEqual(indexableToolRoutes)
    expect(auditResult.missingToolPages).toEqual([])
    expect(auditResult.unindexedToolPages).toEqual([])
    expect(auditResult.toolRoutes.every((route) => linkResolves(route))).toBe(true)
    expect(linkResolves('/tools/not-a-real-tool')).toBe(false)
  })

  it('treats broken tool links as audited failures', () => {
    expect(findBrokenLinks([{ from: 'test fixture', to: '/tools/not-a-real-tool' }])).toEqual([
      '/tools/not-a-real-tool\t(from test fixture)',
    ])
  })

  it('rejects internal links the canonical-marketing middleware redirects', () => {
    // A link to a permanent-redirect source resolves only after a 301 hop, which
    // is what parks the URL in Google's "Page with redirect" bucket. It must be
    // reported like a broken link so the href is written against the destination.
    for (const [source, destination] of Object.entries(LEGACY_MARKETING_REDIRECTS)) {
      expect(redirectTarget(source)).toBe(destination)
      expect(linkResolves(source)).toBe(false)
      expect(redirectTarget(destination)).toBeNull()
    }

    expect(redirectTarget('/templates/donation-form-template')).toBeNull()
    expect(findBrokenLinks([
      { from: 'test fixture', to: '/templates/warehouse-inventory-check-in-template' },
    ])).toEqual([
      '/templates/warehouse-inventory-check-in-template\t(from test fixture)',
    ])
  })

  it('extracts rich-text body links from both raw and string-escaped markup', () => {
    // Template descriptions and blog article HTML ship `<a href>` markup that the
    // `to:` spellings cannot see. Two dead /solutions links and a template link
    // to a page that never existed shipped through exactly this blind spot.
    expect(extractBodyLinks(`<a href="/solutions/digital-forms">x</a>`))
      .toEqual(['/solutions/digital-forms'])
    expect(extractBodyLinks(String.raw`"desc": "<a href=\"/features/pdf-export\">x</a>"`))
      .toEqual(['/features/pdf-export'])
    expect(extractBodyLinks(`<a href='/blog/how-to-create-a-form'>x</a>`))
      .toEqual(['/blog/how-to-create-a-form'])
    expect(extractBodyLinks('<a href="https://example.com/x">x</a><a href="#anchor">y</a>'))
      .toEqual([])
  })

  it('models every link an upgraded industry hub guide renders', async () => {
    // The guides (data/seo/industry-hubs/*.js, plan item #27) render their
    // template cards, video anchors, capability owners, help articles, the
    // owner pages of what the templates' forms use, and related links. The
    // audit must see exactly those, from the guide's own view model, so a
    // broken or redirected target on a hub fails here instead of shipping.
    expect([...industryHubGuideSlugs].sort()).toEqual([...INDUSTRY_HUB_GUIDE_SLUGS].sort())
    const local = (path: string) => (path.split(/[?#]/)[0].replace(/\/+$/, '') || '/')
    for (const slug of INDUSTRY_HUB_GUIDE_SLUGS) {
      const guide = await loadIndustryHubGuide(slug)
      const rendered = new Set<string>([
        ...guide.workflow.steps.flatMap((step: any) => step.templates.flatMap((item: any) => [item.path, item.video?.href])),
        ...guide.videos.map((video: any) => video.href),
        ...guide.builtWith.groups.flatMap((group: any) => [group.owner?.path, ...group.templates.map((item: any) => item.path)]),
        ...guide.capabilities.rows.flatMap((row: any) => [row.owner?.path, row.help?.path]),
        ...guide.related.map((link: any) => link.to),
      ].filter((path): path is string => typeof path === 'string' && path.startsWith('/')).map(local))
      const modelled = industryHubGuideEdges
        .filter((edge: { from: string }) => edge.from === `pages/templates/industries/[slug].vue#${slug}`)
        .map((edge: { to: string }) => edge.to)
      expect(modelled.sort(), slug).toEqual([...rendered].sort())
    }
  })

  it('audits the Hebrew hub content links, which the body scan cannot see', () => {
    // The industry hubs render meta.he.js's templateLinks as NuxtLinks, spelled
    // `to: '...'`. A hub link to a redirected template page shipped while the
    // file was in no link source.
    expect(HUB_CONTENT_LINK_SOURCES).toContain('data/forms/templates/meta.he.js')
    const links = extractHubContentLinks(`templateLinks: [
      { label: 'א', to: '/templates/warehouse-inventory-check-in-template' },
      { label: 'ב', to: "/templates/donation-form-template/" },
      { label: 'ג', to: 'https://example.com/x' },
    ], body: '<a href="/pricing">x</a>'`)
    expect(links).toEqual([
      '/templates/warehouse-inventory-check-in-template',
      '/templates/donation-form-template',
      '/pricing',
    ])
    expect(findBrokenLinks(links.map((to) => ({ from: 'test fixture', to })))).toEqual([
      '/templates/warehouse-inventory-check-in-template\t(from test fixture)',
    ])
  })

  it('keeps every live tool discoverable without credit from the HTML sitemap', () => {
    expect(auditResult.toolOrphans).toEqual([])
    expect(auditResult.toolInboundSources.flatMap(({ sources }) => sources)).not.toContain(
      'pages/sitemap.vue',
    )
  })

  it('keeps every priority tool above its curated inbound-source floor', () => {
    expect(auditResult.priorityToolRoutes.length).toBeGreaterThan(0)
    expect(buildUnderLinkedPriorityTools()).toEqual([])
    expect(auditResult.underLinkedPriorityTools).toEqual([])

    const reported = buildUnderLinkedPriorityTools(Number.POSITIVE_INFINITY)
    expect(reported.map(({ route }) => route).sort()).toEqual(
      [...auditResult.priorityToolRoutes].sort(),
    )
    expect(reported.map(({ inbound }) => inbound)).toEqual(
      reported.map(({ inbound }) => inbound).sort((a, b) => a - b),
    )
  })

  it('reports under-linked pages below the threshold as a ranked list', () => {
    const underLinked = buildUnderLinked(3)
    // Every reported page has between 1 and (min-1) distinct inbound sources.
    for (const row of underLinked) {
      expect(row.inbound).toBeGreaterThanOrEqual(1)
      expect(row.inbound).toBeLessThan(3)
      expect(auditResult.orphanCandidates).toContain(row.route)
    }
    // Sorted ascending by inbound count (weakest first) for actionable triage.
    const counts = underLinked.map((r) => r.inbound)
    expect(counts).toEqual([...counts].sort((a, b) => a - b))
  })

  it('keeps every gated landing page at >= 2 distinct inbound sources', () => {
    // Durable floor (fail CI): a healthy graph gives every indexable landing
    // page at least two distinct internal-link sources. New pages must be wired
    // into the graph (sibling cross-links / footer / hub) before shipping.
    expect(buildUnderLinked(2)).toEqual([])
  })

  it('keeps every money template pointing at a real page', () => {
    // The curated money set must never reference a renamed / typo'd slug.
    expect(auditResult.unknownMoneyTemplates).toEqual([])
  })

  it('resolves author pages, not the /authors namespace or an unknown author', () => {
    expect(auditResult.authorRoutes).toEqual(['/authors/tomer-gal'])
    expect(linkResolves('/authors/tomer-gal')).toBe(true)
    expect(linkResolves('/authors')).toBe(false)
    expect(linkResolves('/authors/someone-else')).toBe(false)
    expect(findBrokenLinks([{ from: 'fixture.vue', to: '/authors/someone-else' }]))
      .toEqual(['/authors/someone-else\t(from fixture.vue)'])
  })

  it('reaches every author page from >= 3 distinct bylines and trust pages', () => {
    expect(buildUnderLinkedAuthorPages(3)).toEqual([])
    expect(auditResult.underLinkedAuthorPages).toEqual([])
    expect(auditResult.inboundCountFor('/authors/tomer-gal')).toBeGreaterThanOrEqual(3)
  })

  it('models the how-to video family: the hub, every watch page, and nothing else under /videos', () => {
    expect(auditResult.videoRoutes).toEqual(howToVideoCatalog.map((video: { slug: string }) => `/videos/${video.slug}`))
    expect(linkResolves('/videos')).toBe(true)
    for (const route of auditResult.videoRoutes) expect(linkResolves(route), route).toBe(true)
    expect(linkResolves('/videos/not-a-real-video')).toBe(false)
    expect(findBrokenLinks([{ from: 'fixture.vue', to: '/videos/not-a-real-video' }]))
      .toEqual(['/videos/not-a-real-video\t(from fixture.vue)'])
  })

  it('counts the feature pages that embed a clip as links to its watch page', () => {
    const embed = '<HowToVideoEmbed slug="conditional-logic-show-hide-field" heading="צפו" />'
    expect([...embed.matchAll(HOW_TO_VIDEO_EMBED)].map((match) => match[1])).toEqual(['conditional-logic-show-hide-field'])
    expect(auditResult.inboundCountFor('/videos/conditional-logic-show-hide-field')).toBeGreaterThanOrEqual(2)
  })

  it('leaves no how-to video watch page an orphan', () => {
    expect(buildUnderLinkedVideoPages()).toEqual([])
    expect(auditResult.underLinkedVideoPages).toEqual([])
  })

  it('reaches every hub from >= 3 sources outside its own pages, the header menu and the footer among them', () => {
    expect(auditResult.hubRoutes).toEqual(expect.arrayContaining(['/help', '/guides', '/developers', '/videos', '/changelog', '/integrations', '/features']))
    expect(buildUnderLinkedHubs(3)).toEqual([])
    expect(auditResult.underLinkedHubs).toEqual([])
    for (const hub of auditResult.hubRoutes) {
      const sources = hubInboundSources(hub)
      expect(sources.every((from: string) => !from.startsWith(`pages${hub}/`)), hub).toBe(true)
      if (SITE_NAV_LINKS.some((link: { to: string }) => link.to === hub)) expect(sources, hub).toContain('data/site-navigation.js')
    }
    expect(hubInboundSources('/help')).toContain('components/global/SiteFooter.vue')
  })

  it('guarantees >= 3 distinct inbound contextual sources for every money template', () => {
    // Hard invariant (fail CI): high-value template detail pages
    // (form-101/116/119, work-log, employment-agreement, rental-agreement) are
    // the cluster's main authority lever. Each must receive at least three
    // distinct inbound contextual links from high-authority surfaces (gov-forms
    // hub, solutions, blogs, feature pages). New money templates added to the
    // curated set must be wired in before shipping.
    expect(buildUnderLinkedMoneyTemplates(3)).toEqual([])
    expect(auditResult.underLinkedMoneyTemplates).toEqual([])
  })
})
