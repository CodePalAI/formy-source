import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import sitemap from '../../sitemap.js'
import templateIndustries from '../../data/forms/templates/industries.json'
import templateTypes from '../../data/forms/templates/types.json'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { indexableComparePages } from '../../data/seo/comparison-pages.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { LEGACY_MARKETING_REDIRECTS, canonicalMarketingLocation } from '../../lib/seo/internal-ref.js'
import {
  AI_TRAINING_ALLOW_PATHS,
  AI_TRAINING_CRAWLERS,
  AI_TRAINING_CRAWLER_POLICIES,
  AI_TRAINING_CRAWLER_POLICY,
  AI_TRAINING_MACHINE_READABLE_PATHS,
  CRAWLABLE_NOINDEX_ENTRY_ROBOTS,
  INDEXABLE_DYNAMIC_ROUTE_FAMILIES,
  INDEXABLE_STATIC_MARKETING_PATHS,
  LEGACY_BLOCKED_TRAINING_CRAWLERS,
  NOINDEX_ROUTE_RULE_PATTERNS,
  NOINDEXED_TEMPLATE_PATHS,
  PRUNED_TEMPLATE_INDUSTRY_PATHS,
  PRUNED_TEMPLATE_INDUSTRY_SLUGS,
  PRUNED_TEMPLATE_TYPE_PATHS,
  PRUNED_TEMPLATE_TYPE_SLUGS,
  PRODUCTION_ROBOTS_ALLOW_PATHS,
  PRODUCTION_ROBOTS_DISALLOW_PATHS,
  PUBLISHED_INTEGRATION_PATHS,
  REDIRECTED_MARKETING_PATHS,
  RETIRED_MARKETING_PATHS,
  SITEMAP_EXCLUDE_PATTERNS,
  STATIC_MARKETING_SITEMAP_ENTRIES,
  buildRobotsTxt,
  getCrawlableNoindexRobots,
  getRobotsTxtEnv,
  isNoindexedMarketingPath,
  isPrunedTemplateIndustrySlug,
  isPrunedTemplateTypeSlug,
  normalizeIndexHost,
  pathIsDisallowedByProductionRobots,
  pathIsDisallowedByRobotsRules,
  pathIsIndexableMarketingRoute,
  pathIsInSitemapExclude,
  pathMatchesPattern,
  pathMatchesRobotsRule,
  shouldDeferToFormIndexing,
  shouldIndexDeployment,
} from '../../lib/seo/indexability-contract.js'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const readClientFile = (relativePath: string) => readFileSync(resolve(clientRoot, relativePath), 'utf8')

describe('respondent deployment indexing policy', () => {
  it.each([
    ['production', 'https://forms.customer.example.com', 'forms.customer.example.com', true],
    ['local', 'https://forms.customer.example.com', 'forms.customer.example.com', false],
    ['production', 'https://forms.customer.example.com', 'localhost:3000', false],
    ['production', 'https://preview.formy.co.il', 'preview.formy.co.il', false],
    ['production', 'https://site.netlify.app', 'site.netlify.app', false],
    ['production', '', 'forms.customer.example.com', false],
    ['local', 'https://formy.co.il', 'formy.co.il', true],
    ['production', 'https://formy.co.il', 'staging.customer.example.com', true],
  ])('%s %s requested as %s defers to the form: %s', (env, appUrl, host, expected) => {
    expect(shouldDeferToFormIndexing({ env, appUrl, host })).toBe(expected)
  })
})

// Agents that answer, cite or fetch for a user rather than train. None may get
// a group of its own: a named group would drop the shared group's application
// blocks for it.
const SEARCH_RETRIEVAL_AND_USER_AGENTS = [
  'Googlebot', 'Google-Agent', 'Bingbot', 'Applebot',
  'OAI-SearchBot', 'ChatGPT-User', 'OAI-AdsBot',
  'Claude-SearchBot', 'Claude-User',
  'PerplexityBot', 'Perplexity-User',
  'Meta-WebIndexer', 'Meta-ExternalFetcher', 'facebookexternalhit',
  'Amzn-SearchBot', 'Amzn-User',
  'MistralAI-Index', 'MistralAI-User',
  'DuckAssistBot',
]

type RobotsRules = { allow: string[], disallow: string[] }
type RobotsGroup = { agents: string[], rules: RobotsRules }

// RFC 9309: user-agent lines in a row open one group, and a user-agent line
// after a rule opens the next.
const robotsGroups = (robotsTxt: string) => {
  const groups: RobotsGroup[] = []
  let current: RobotsGroup | null = null
  let readingRules = false
  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim()
    const separator = line.indexOf(':')
    if (separator < 0) continue
    const key = line.slice(0, separator).trim().toLowerCase()
    const value = line.slice(separator + 1).trim()
    if (key === 'user-agent') {
      if (!current || readingRules) {
        current = { agents: [], rules: { allow: [], disallow: [] } }
        groups.push(current)
        readingRules = false
      }
      current.agents.push(value.toLowerCase())
    } else if ((key === 'allow' || key === 'disallow') && current) {
      readingRules = true
      if (value) current.rules[key].push(value)
    }
  }
  return groups
}

// RFC 9309: a crawler obeys every group naming its product token
// (case-insensitively), else the `*` group.
const robotsRulesFor = (robotsTxt: string, userAgent: string): RobotsRules => {
  const groups = robotsGroups(robotsTxt)
  const named = groups.filter(group => group.agents.includes(userAgent.toLowerCase()))
  const chosen = named.length ? named : groups.filter(group => group.agents.includes('*'))
  return {
    allow: chosen.flatMap(group => group.rules.allow),
    disallow: chosen.flatMap(group => group.rules.disallow),
  }
}

const robotsAllows = (robotsTxt: string, userAgent: string, path: string) =>
  !pathIsDisallowedByRobotsRules(path, robotsRulesFor(robotsTxt, userAgent))

// A concrete URL a robots rule applies to: `*` becomes a segment, `$` ends it.
const sampleUrlForRobotsRule = (rule: string) => {
  const path = rule.replace(/\*/g, 'example')
  if (path.endsWith('$')) return path.slice(0, -1)
  if (path.endsWith('?')) return `${path}ref=example`
  if (path.endsWith('/')) return `${path}example`
  return path
}

describe('AI-training crawler policy (docs/seo/decision-log/2026-10-16-ai-training-crawler-policy.md)', () => {
  const origin = 'https://formy.co.il'
  const firstParty = (trainingPolicy: string) => buildRobotsTxt({ env: 'production', origin, trainingPolicy })
  const wildcardGroup = (robotsTxt: string) => robotsTxt.split('\n\n').find(group => /^User-agent:\s*\*$/m.test(group))
  const hosts = [
    { label: 'first-party production', options: { env: 'production', origin } },
    { label: 'a customer domain', options: { env: 'production', allowEntryCrawling: false } },
    { label: 'a self-hosted forms-only deployment', options: { env: 'local', origin: 'https://forms.customer.example.com', formsOnly: true } },
  ]
  const closedToTraining = [
    '/forms/example', '/forms/example?ref=share', '/forms/create', '/forms/create/guest',
    '/forms/create/guest?template=form-116', '/forms/example/edit', '/forms/example/show/share',
    '/register', '/login', '/templates/my-templates', '/templates/my-templates/', '/templates/my-templates?tab=1',
    '/api/forms/example', '/open/forms/example', '/forms/assets/logo.png', '/storage/files/example.pdf',
    '/local/temp/example', '/mcp', '/.well-known/oauth-authorization-server',
    '/settings/notifications', '/onboarding/phone', '/evidence/copies/token', '/signing/token', '/verify',
    '/made-with-formy', '/open-source', '/report-content', '/studio', '/cashcow/settings',
    '/home', '/admin', '/_nuxt/entry.js', '/img/example.png',
  ]

  it('records three options, and production robots.txt follows the chosen one', () => {
    expect(AI_TRAINING_CRAWLER_POLICIES).toEqual(['blocked', 'marketing', 'public'])
    expect(AI_TRAINING_CRAWLER_POLICIES).toContain(AI_TRAINING_CRAWLER_POLICY)
    expect(buildRobotsTxt({ env: 'production', origin })).toBe(firstParty(AI_TRAINING_CRAWLER_POLICY))
  })

  it.each(hosts)('never changes the group search engines and retrieval agents follow on $label', ({ options }) => {
    const [blocked, ...others] = AI_TRAINING_CRAWLER_POLICIES.map(trainingPolicy => buildRobotsTxt({ ...options, trainingPolicy }))
    expect(wildcardGroup(blocked)).toBeTruthy()
    for (const robots of others) {
      expect(wildcardGroup(robots)).toBe(wildcardGroup(blocked))
    }
  })

  it('leaves preview hosts closed to every crawler under every option', () => {
    const outputs = AI_TRAINING_CRAWLER_POLICIES.map(trainingPolicy =>
      buildRobotsTxt({ env: 'staging', origin: 'https://preview.formy.co.il', trainingPolicy }))
    expect(new Set(outputs).size).toBe(1)
    expect(outputs[0]).toBe('User-agent: *\nDisallow: /\nSitemap: https://preview.formy.co.il/sitemap.xml\n')
  })

  it("'blocked' reproduces the 2026-09-15 policy, and an unknown option falls back to it", () => {
    const robots = firstParty('blocked')
    expect(robots.slice(robots.indexOf('# Search and retrieval'))).toBe([
      '# Search and retrieval crawlers inherit the shared path restrictions above.',
      '# Keep the existing training and corpus crawler opt-outs.',
      'User-agent: GPTBot', 'Disallow: /', '',
      'User-agent: ClaudeBot', 'Disallow: /', '',
      'User-agent: CCBot', 'Disallow: /', '',
      'User-agent: anthropic-ai', 'Disallow: /', '',
      'Sitemap: https://formy.co.il/sitemap.xml', '',
    ].join('\n'))
    expect(buildRobotsTxt({ env: 'production', origin, trainingPolicy: 'everything' })).toBe(robots)
  })

  it('keeps training tokens and search, retrieval and user agents apart', () => {
    const training = AI_TRAINING_CRAWLERS.map(token => token.toLowerCase())
    expect(new Set(training).size).toBe(training.length)
    for (const token of LEGACY_BLOCKED_TRAINING_CRAWLERS) expect(training).toContain(token.toLowerCase())
    for (const agent of SEARCH_RETRIEVAL_AND_USER_AGENTS) expect(training).not.toContain(agent.toLowerCase())
  })

  it("'marketing' puts every training token in one group, most specific rules first", () => {
    const robots = firstParty('marketing')
    const groups = robotsGroups(robots).filter(group => group.agents.some(agent => agent !== '*'))
    expect(groups).toHaveLength(1)
    expect(groups[0].agents).toEqual(AI_TRAINING_CRAWLERS.map(token => token.toLowerCase()))

    // Longest-match crawlers ignore rule order; a first-match crawler reads the
    // carve-outs, then the marketing pages, then the closing `Disallow: /`.
    const block = robots.split('\n\n').find(group => group.includes(`User-agent: ${AI_TRAINING_CRAWLERS[0]}`)) || ''
    const rules = block.split('\n').filter(line => /^(Allow|Disallow):/.test(line))
    const firstAllow = rules.findIndex(line => line.startsWith('Allow:'))
    expect(rules.slice(0, firstAllow).every(line => line.startsWith('Disallow: /') && line !== 'Disallow: /')).toBe(true)
    expect(rules.slice(firstAllow, -1).every(line => line.startsWith('Allow:'))).toBe(true)
    expect(rules.at(-1)).toBe('Disallow: /')
  })

  it("'marketing' lets training tokens read every page in the XML sitemap", async () => {
    const robots = firstParty('marketing')
    const rules = robotsRulesFor(robots, AI_TRAINING_CRAWLERS[0])
    for (const token of AI_TRAINING_CRAWLERS) expect(robotsRulesFor(robots, token)).toEqual(rules)

    await withNetworkDenied(async () => {
      const sitemapPaths = (await sitemap.urls()).map(entry => entry.url)
      // 400 since 2026-11-18: lane H's batch H1b took the 11 switching pages and the blog's form systems
      // comparison out of the sitemap (412 -> 400). 399 since 2026-11-21: compare item 1 merged
      // /solutions/google-forms-alternative into /compare/google-forms. 307 since 2026-11-26: the
      // SEO/GEO sweep noindexed 45 translated templates and 8 tax/NI guides, retired 20 US-only
      // templates and executed the open merges, and indexed 5 switching pages and /hebrew-form-builder.
      // One URL fewer with H3: the blog's hidden-costs post merged into the pricing guide.
      expect(sitemapPaths.length).toBeGreaterThanOrEqual(307)
      for (const path of [...sitemapPaths, ...AI_TRAINING_MACHINE_READABLE_PATHS]) {
        expect(pathIsDisallowedByRobotsRules(path, rules), `${path} should be open to training crawlers`).toBe(false)
      }
    })
  }, 10000)

  it("'marketing' keeps respondent forms, the app, the API and uploads closed to every training token", () => {
    const robots = firstParty('marketing')
    for (const token of AI_TRAINING_CRAWLERS) {
      for (const path of closedToTraining) {
        expect(robotsAllows(robots, token, path), `${token} must not read ${path}`).toBe(false)
      }
    }
  })

  it("'marketing' closes to training tokens every application route the shared group lists, entry pages included", () => {
    const robots = firstParty('marketing')
    for (const rule of PRODUCTION_ROBOTS_DISALLOW_PATHS) {
      const url = sampleUrlForRobotsRule(rule)
      for (const token of AI_TRAINING_CRAWLERS) {
        expect(robotsAllows(robots, token, url), `${token} must not read ${url}`).toBe(false)
      }
    }
  })

  it("'marketing' opens marketing pages and machine-readable summaries only", () => {
    expect(AI_TRAINING_ALLOW_PATHS).toContain('/$')
    for (const rule of AI_TRAINING_ALLOW_PATHS) {
      const url = sampleUrlForRobotsRule(rule)
      expect(url.startsWith('/forms/'), `${rule} must not open respondent forms`).toBe(false)
      expect(
        pathIsIndexableMarketingRoute(url) || AI_TRAINING_MACHINE_READABLE_PATHS.includes(url),
        `${rule} opens ${url}, which is not a marketing page`,
      ).toBe(true)
    }
  })

  it("'marketing' keeps search, retrieval and user agents on the shared group", () => {
    const robots = firstParty('marketing')
    const shared = robotsRulesFor(robots, '*')
    for (const agent of SEARCH_RETRIEVAL_AND_USER_AGENTS) {
      expect(robotsRulesFor(robots, agent), agent).toEqual(shared)
      for (const path of ['/', '/pricing', '/blog/example', '/forms/example', '/register', '/forms/create/guest']) {
        expect(robotsAllows(robots, agent, path), `${agent} should read ${path}`).toBe(true)
      }
      for (const path of ['/forms/create', '/forms/example/edit', '/templates/my-templates', '/admin', '/signing/token']) {
        expect(robotsAllows(robots, agent, path), `${agent} must not read ${path}`).toBe(false)
      }
    }
  })

  it.each(hosts.slice(1))("'marketing' gives training tokens nothing on $label", ({ options }) => {
    const robots = buildRobotsTxt({ ...options, trainingPolicy: 'marketing' })
    for (const token of AI_TRAINING_CRAWLERS) {
      expect(robotsRulesFor(robots, token)).toEqual({ allow: [], disallow: ['/'] })
    }
    expect(robotsAllows(robots, 'OAI-SearchBot', '/forms/example')).toBe(true)
  })

  it("'public' lets training tokens follow the shared group", () => {
    const robots = firstParty('public')
    const agents = robotsGroups(robots).flatMap(group => group.agents)
    expect(agents).toEqual(['*'])
    for (const token of [...AI_TRAINING_CRAWLERS, ...LEGACY_BLOCKED_TRAINING_CRAWLERS]) {
      expect(robotsAllows(robots, token, '/forms/example'), token).toBe(true)
      expect(robotsAllows(robots, token, '/forms/example/edit'), token).toBe(false)
    }
  })
})

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The first slug a sample can use; `skip` leaves out the hubs the contract prunes.
const firstSlug = (source: Record<string, { slug?: string }>, skip: (slug: string) => boolean = () => false) => {
  const entry = Object.values(source).find((item) => item?.slug && !skip(item.slug))
  if (!entry?.slug) throw new Error('Expected at least one slugged entry')
  return entry.slug
}

const staticPathToPageFile = (path: string) => {
  if (path === '/') return 'pages/index.vue'

  const segments = path.replace(/^\/+|\/+$/g, '').split('/')
  const directPageFile = `pages/${segments.join('/')}.vue`
  if (existsSync(resolve(clientRoot, directPageFile))) return directPageFile

  return `pages/${segments.join('/')}/index.vue`
}

const staticPathToH1SourceFile = (path: string) => {
  if (path === '/') return 'components/landing/LandingHero.vue'

  return staticPathToPageFile(path)
}

// The XML sitemap is built from committed data only. Any network call from
// sitemap.urls() fails the test instead of quietly reaching a third party.
const withNetworkDenied = async (callback: () => Promise<void>) => {
  const fetchMock = vi.fn().mockRejectedValue(new Error('sitemap.urls() must not fetch'))

  vi.stubGlobal('fetch', fetchMock)

  try {
    await callback()
    expect(fetchMock).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
}

// Templates the sitemap must list once. The translated skeletons that were
// here (customer complaint, newsletter, tutoring, enrollment) left the index
// on 2026-11-26 until their rewrite, and the US-only ones left the site.
const affectedIndexedTemplateSlugs = [
  'employee-onboarding-form-template',
  'legal-matter-client-enquiry-form-template',
  'healthcare-provider-feedback-form-template',
  'health-declaration-form-template',
  'form-135',
]

describe('indexability contract', () => {
  it('keeps sitemap excludes aligned with the shared contract', () => {
    expect(sitemap.exclude).toEqual(SITEMAP_EXCLUDE_PATTERNS)
    // Containment, not equality: every noindexed path is sitemap-excluded, but
    // the excludes also cover the 301 sources, which must NOT be noindexed, the
    // retired pages, which answer 410, and the noindexed templates, whose page
    // sends its own noindex.
    for (const pattern of NOINDEX_ROUTE_RULE_PATTERNS) {
      expect(SITEMAP_EXCLUDE_PATTERNS, `${pattern} must also be sitemap-excluded`).toContain(pattern)
    }
    expect([...SITEMAP_EXCLUDE_PATTERNS].sort()).toEqual([...new Set([
      ...NOINDEX_ROUTE_RULE_PATTERNS,
      ...NOINDEXED_TEMPLATE_PATHS,
      ...REDIRECTED_MARKETING_PATHS,
      ...RETIRED_MARKETING_PATHS,
    ])].sort())
    expect(sitemap.autoLastmod).toBe(false)
  })

  it('excludes marketing redirect sources from the sitemap without noindex patterns', () => {
    for (const source of Object.keys(LEGACY_MARKETING_REDIRECTS)) {
      expect(
        NOINDEX_ROUTE_RULE_PATTERNS.filter(pattern => pathMatchesPattern(source, pattern)),
        `${source} must not match an exact or inherited noindex pattern`,
      ).toEqual([])
      expect(pathIsInSitemapExclude(source), `${source} should be excluded from the sitemap`).toBe(true)
    }
  })

  describe('pruned /templates/types hubs (board rows 8 + 44)', () => {
    // Every `/templates/types/*` URL that had at least one impression over the
    // property's whole Search Console history (all countries,
    // 2026-01-01 -> 2026-07-30; first data 2026-05-01). Measured 2026-07-30,
    // confirmed by two independent GSC queries. Re-measured 2026-11-02 over
    // the whole retained history to 2026-10-31 (all countries, web), which
    // added donation, evaluation, payment, request and rsvp. A page that earns
    // impressions must never be pruned on a pattern match, so pin the list here.
    //
    // 2026-11-05: the helpful content audit noindexed nine of them by verdict,
    // not by pattern (docs/seo/decision-log/2026-11-05-helpful-content-template-hub-noindex.md,
    // item 9 of the owner's list): donation, evaluation, event_registration,
    // field_report, lead_generation, legal, payment, request and research.
    // Search Console sets the order of that work, never the verdict. The audit
    // merged the other seven into the page that serves their reader (item 10
    // of the owner's list; docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md),
    // each leaving this list, and the taxonomy, with its 301. No type hub has
    // been indexable since.
    const typeSlugsWithMeasuredDemand: string[] = []

    it('prunes only slugs that exist in the type taxonomy', () => {
      const knownSlugs = new Set(Object.values(templateTypes).map((type) => type.slug))
      for (const slug of PRUNED_TEMPLATE_TYPE_SLUGS) {
        expect(knownSlugs, `pruned slug ${slug} is not a real template type`).toContain(slug)
      }
      expect(new Set(PRUNED_TEMPLATE_TYPE_SLUGS).size).toBe(PRUNED_TEMPLATE_TYPE_SLUGS.length)
    })

    it('never prunes a type hub that has measured search demand', () => {
      for (const slug of typeSlugsWithMeasuredDemand) {
        expect(isPrunedTemplateTypeSlug(slug), `${slug} earns impressions and must stay indexable`).toBe(false)
        expect(pathIsInSitemapExclude(`/templates/types/${slug}`)).toBe(false)
      }
    })

    it('keeps every pruned hub noindexed, followed, and out of the sitemap', () => {
      const nuxtConfig = readClientFile('nuxt.config.ts')
      for (const routePath of PRUNED_TEMPLATE_TYPE_PATHS) {
        expect(pathIsInSitemapExclude(routePath)).toBe(true)
        expect(NOINDEX_ROUTE_RULE_PATTERNS).toContain(routePath)
        // `follow` (not `nofollow`): the hub is the only internal link to the
        // single template it wraps, so link discovery has to survive the prune.
        expect(nuxtConfig, `missing noindex, follow route rule for ${routePath}`).toMatch(
          new RegExp(`['"]${escapeRegExp(routePath)}['"]:\\s*\\{headers:\\s*\\{['"]X-Robots-Tag['"]:\\s*['"]noindex, follow['"]`),
        )
      }
    })

    it('leaves only the type hubs listed above indexable', () => {
      // A type hub that is neither pruned nor listed would ship indexable
      // without the brief every indexable page needs
      // (docs/seo/page-brief-and-definition-of-done.md).
      const remaining = Object.values(templateTypes)
        .map((type) => type.slug)
        .filter((slug) => !isPrunedTemplateTypeSlug(slug))
      expect([...remaining].sort()).toEqual([...typeSlugsWithMeasuredDemand].sort())
      for (const slug of remaining) {
        expect(pathIsInSitemapExclude(`/templates/types/${slug}`)).toBe(false)
      }
    })
  })

  describe('pruned /templates/industries hubs', () => {
    // Every industry hub with at least one click over the whole retained Search
    // Console history (2025-06-12 -> 2026-10-08), measured 2026-10-11, and
    // again over the whole retained history to 2026-10-31 (all countries,
    // web), measured 2026-11-02. A hub that earns clicks stays indexable
    // however few templates it lists.
    //
    // 2026-11-05: the helpful content audit noindexed seven of them by verdict
    // (docs/seo/decision-log/2026-11-05-helpful-content-template-hub-noindex.md,
    // item 9 of the owner's list): charity, event_planning, food_and_beverage,
    // medical_device, pharmacy, technology and tutoring. None had a click on
    // a query in the audit's 90-day data. Pharmacy (5) and tutoring (1) had a
    // few in the last 28 days overall: Search Console sets the order of work,
    // never the verdict. The audit merges fitness into /solutions/fitness-forms,
    // and parent-teacher conferences and student absence into
    // /solutions/forms-for-schools (301s:
    // docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md),
    // with no click on a query in their 90-day data either.
    const industrySlugsWithClicks = [
      'automotive_forms',
      'human_resources_forms',
      'manufacturing_forms',
      'summer_camps_forms',
    ]

    it('prunes only slugs that exist in the industry taxonomy', () => {
      const knownSlugs = new Set(Object.values(templateIndustries).map((industry) => industry.slug))
      for (const slug of PRUNED_TEMPLATE_INDUSTRY_SLUGS) {
        expect(knownSlugs, `pruned slug ${slug} is not a real template industry`).toContain(slug)
      }
      expect(new Set(PRUNED_TEMPLATE_INDUSTRY_SLUGS).size).toBe(PRUNED_TEMPLATE_INDUSTRY_SLUGS.length)
    })

    it('never prunes an industry hub that has earned clicks', () => {
      for (const slug of industrySlugsWithClicks) {
        expect(isPrunedTemplateIndustrySlug(slug), `${slug} earns clicks and must stay indexable`).toBe(false)
        expect(pathIsInSitemapExclude(`/templates/industries/${slug}`)).toBe(false)
      }
    })

    it('keeps every pruned industry hub noindexed, followed, and out of the sitemap', () => {
      const nuxtConfig = readClientFile('nuxt.config.ts')
      for (const routePath of PRUNED_TEMPLATE_INDUSTRY_PATHS) {
        expect(pathIsInSitemapExclude(routePath)).toBe(true)
        expect(NOINDEX_ROUTE_RULE_PATTERNS).toContain(routePath)
        expect(nuxtConfig, `missing noindex, follow route rule for ${routePath}`).toMatch(
          new RegExp(`['"]${escapeRegExp(routePath)}['"]:\\s*\\{headers:\\s*\\{['"]X-Robots-Tag['"]:\\s*['"]noindex, follow['"]`),
        )
      }
    })
  })

  it('keeps the authenticated template shelf out of the public gallery cache', () => {
    const nuxtConfig = readClientFile('nuxt.config.ts')

    expect(nuxtConfig).toMatch(
      /['"]\/templates\/my-templates['"]:\s*\{[^{}]*swr:\s*false,[^{}]*cache:\s*false,/,
    )
    expect(nuxtConfig).toMatch(
      /['"]\/templates\/my-templates['"]:\s*\{[^{}]*headers:\s*\{[^}]*['"]Cache-Control['"]:\s*['"]private, no-store['"]/,
    )
  })

  it('renders owner-visible template details per request while caching public hubs', () => {
    const nuxtConfig = readClientFile('nuxt.config.ts')

    expect(nuxtConfig).toMatch(
      /['"]\/templates\/\*\*['"]:\s*\{swr:\s*false,\s*cache:\s*false\}/,
    )
    for (const path of [
      '/templates',
      '/templates/types/**',
      '/templates/industries/**',
      '/templates/israeli-government-forms',
      '/templates/survey-templates',
    ]) {
      expect(nuxtConfig).toMatch(new RegExp(`['"]${escapeRegExp(path)}['"]:\\s*\\{swr:\\s*3600\\}`))
    }
    expect(readClientFile('pages/templates/[slug].vue')).toMatch(
      /useResponseHeader\(['"]Cache-Control['"]\)\.value\s*=\s*['"]private, no-store['"]/,
    )
  })

  it('keeps robots.txt generated from the shared contract', () => {
    expect(existsSync(resolve(clientRoot, 'public/robots.txt'))).toBe(false)

    const productionRobots = buildRobotsTxt({ env: 'production', origin: 'https://formy.co.il' })
    const productionRobotsLines = productionRobots.split('\n')
    expect(productionRobots).toContain('Sitemap: https://formy.co.il/sitemap.xml')
    expect(productionRobotsLines).not.toContain('Disallow: /pricing')
    expect(productionRobotsLines).not.toContain('Disallow: /templates')
    expect(productionRobotsLines).not.toContain('Disallow: /integrations')
    expect(productionRobotsLines).not.toContain('Disallow: /solutions')
    for (const path of PRODUCTION_ROBOTS_ALLOW_PATHS) {
      expect(productionRobotsLines).toContain(`Allow: ${path}`)
    }
    // What each training token may read is pinned in 'AI-training crawler policy' above.
    for (const crawler of LEGACY_BLOCKED_TRAINING_CRAWLERS) {
      expect(productionRobotsLines).toContain(`User-agent: ${crawler}`)
    }

    const nonProductionRobots = buildRobotsTxt({ env: 'staging', origin: 'https://staging.formy.co.il' })
    expect(nonProductionRobots).toContain('Disallow: /')
    expect(nonProductionRobots).toContain('Sitemap: https://staging.formy.co.il/sitemap.xml')
  })

  it.each([
    {
      label: 'first-party production',
      options: { env: 'production', origin: 'https://formy.co.il' },
      crawlable: [
        '/', '/pricing', '/templates/form-116', '/blog/free-digital-signature',
        '/register', '/register/', '/register?redirect=/templates/form-116',
        '/login/?ref=home', '/forms/create/guest?template=form-116', '/forms/example',
      ],
      blocked: [
        '/admin', '/admin/?ref=home', '/home', '/forms/create',
        '/forms/example/edit', '/signing/token', '/templates/my-templates',
        '/register/child', '/forms/create/guest/child',
      ],
    },
    {
      label: 'preview hosts',
      options: { env: 'staging', origin: 'https://preview.formy.co.il' },
      crawlable: [],
      blocked: ['/', '/pricing', '/register', '/forms/create/guest', '/forms/example'],
    },
    {
      label: 'self-hosted forms-only deployments',
      options: { env: 'local', origin: 'https://forms.customer.example.com', formsOnly: true },
      crawlable: ['/forms/example', '/_nuxt/example.js'],
      blocked: ['/', '/pricing', '/register', '/forms/create', '/forms/example/edit'],
    },
    {
      label: 'customer domains without first-party entry exceptions',
      options: { env: 'production', allowEntryCrawling: false },
      crawlable: ['/forms/example'],
      blocked: ['/register', '/login', '/forms/create/guest', '/admin', '/forms/example/edit'],
    },
  ])('keeps retrieval crawlers on the shared path policy for $label', ({ options, crawlable, blocked }) => {
    const robots = buildRobotsTxt(options)
    const agents = Array.from(robots.matchAll(/^User-agent:\s*(.+)$/gmi), match => match[1].trim().toLowerCase())
    for (const crawler of SEARCH_RETRIEVAL_AND_USER_AGENTS) {
      expect(agents, `${crawler} must inherit the shared policy`).not.toContain(crawler.toLowerCase())
    }

    expect(agents.filter(agent => agent === '*')).toHaveLength(1)
    const wildcardGroup = robots.split('\n\n').find(group => /^User-agent:\s*\*$/mi.test(group))
    if (!wildcardGroup) throw new Error('Generated robots.txt must contain the shared wildcard group')
    const lines = wildcardGroup.split('\n')
    const rules = {
      allow: lines.filter(line => line.startsWith('Allow: ')).map(line => line.slice('Allow: '.length)),
      disallow: lines.filter(line => line.startsWith('Disallow: ')).map(line => line.slice('Disallow: '.length)),
    }
    for (const path of crawlable) {
      expect(pathIsDisallowedByRobotsRules(path, rules), `${path} remains crawlable`).toBe(false)
    }
    for (const path of blocked) {
      expect(pathIsDisallowedByRobotsRules(path, rules), `${path} remains blocked`).toBe(true)
    }
  })

  it('keeps route-level noindex headers represented in nuxt route rules', () => {
    const nuxtConfig = readClientFile('nuxt.config.ts')

    for (const pattern of NOINDEX_ROUTE_RULE_PATTERNS) {
      // Route rules may carry other keys alongside `headers` (e.g. `ssr: false`
      // on the authenticated app surfaces), so allow anything before it as long
      // as the noindex header is still on the same rule.
      const routeRuleRegex = new RegExp(
        `['"]${escapeRegExp(pattern)}['"]:\\s*\\{[^{}]*headers:\\s*\\{['"]X-Robots-Tag['"]:\\s*['"]noindex`,
      )
      expect(nuxtConfig, `missing noindex route rule for ${pattern}`).toMatch(routeRuleRegex)
    }

    expect(nuxtConfig).toContain("'/solutions/**': {swr: 3600}")
  })

  it('consolidates every duplicate "-1" template slug to its canonical base', () => {
    const nuxtConfig = readClientFile('nuxt.config.ts')

    // Templates whose slug collided during the upstream seed and got an auto
    // "-1" suffix. Each duplicate must 301 to its clean canonical base so the
    // cannibalizing pair collapses to one indexable URL (SEO-033).
    const duplicateSlugPairs: Array<[string, string]> = [
      ['client-inquiry-service-request-form-template-1', 'client-inquiry-service-request-form-template'],
      // The December holiday event merged into the business event template on
      // 2026-11-06, so its "-1" duplicate goes straight to the final page.
      ['december-holiday-event-registration-form-template-1', 'business-event-registration-form-template'],
      // GEN-TEMPLATESEO: this one deliberately skips its stripped base slug.
      // /templates/donation-form-template-for-online-fundraising shipped with an
      // empty Hebrew body and now 301s to /templates/donation-form-template
      // itself, so pointing the "-1" duplicate at the stripped base would build
      // a two-hop redirect chain. It goes straight to the final canonical page.
      ['donation-form-template-for-online-fundraising-1', 'donation-form-template'],
      ['employee-exit-interview-form-template-1', 'employee-exit-interview-form-template'],
      ['leave-request-form-template-1', 'leave-request-form-template'],
      ['product-inquiry-and-quote-request-form-template-1', 'product-inquiry-and-quote-request-form-template'],
      ['warehouse-inventory-check-in-form-template-1', 'warehouse-inventory-check-in-form-template'],
    ]

    for (const [duplicateSlug, canonicalSlug] of duplicateSlugPairs) {
      const duplicatePath = `/templates/${duplicateSlug}`
      const canonicalPath = `/templates/${canonicalSlug}`

      expect(duplicateSlug, 'duplicate and canonical must differ').not.toBe(canonicalSlug)

      // Marketing aliases use the redirect alone and stay out of the sitemap.
      expect(pathIsInSitemapExclude(duplicatePath), `${duplicatePath} should be excluded from the sitemap`).toBe(true)
      expect(NOINDEX_ROUTE_RULE_PATTERNS, `${duplicatePath} redirects, so it must not be noindexed`).not.toContain(duplicatePath)

      // ...and the canonical middleware maps it straight to its final target.
      expect(LEGACY_MARKETING_REDIRECTS[duplicatePath], `${duplicatePath} should 301 to ${canonicalPath}`).toBe(canonicalPath)
      const queryPreservingRouteRule = new RegExp(
        `['"]${escapeRegExp(duplicatePath)}['"]:\\s*\\{[^\\n]*?redirect:`,
      )
      expect(nuxtConfig, `${duplicatePath} must not preserve ref through a route-rule redirect`).not.toMatch(queryPreservingRouteRule)

      // The canonical base must stay live (never swept up with its duplicate):
      // indexable, or a translated skeleton noindexed on 26 Nov 2026 until its
      // rewrite (NOINDEXED_TEMPLATES), which stays live and followed.
      expect(
        pathIsInSitemapExclude(canonicalPath) && !NOINDEXED_TEMPLATE_PATHS.includes(canonicalPath),
        `${canonicalPath} must stay live`,
      ).toBe(false)
      expect(LEGACY_MARKETING_REDIRECTS).not.toHaveProperty(canonicalPath)
    }
  })

  it('consolidates imported English comparison and industry routes', () => {
    const nuxtConfig = readClientFile('nuxt.config.ts')
    const redirects: Record<string, string> = {
      '/industry': '/solutions/forms-for-accountants',
      '/opnform-vs-123formbuilder': '/compare',
      '/opnform-vs-fillout': '/compare',
      '/opnform-vs-formbricks': '/compare',
      '/opnform-vs-formio': '/compare',
      '/opnform-vs-googleforms': '/compare/google-forms',
      '/opnform-vs-heyform': '/compare',
      '/opnform-vs-jotform': '/compare/jotform',
      '/opnform-vs-tally': '/compare/tally',
      // /compare/typeform is indexed again since 2026-11-26.
      '/opnform-vs-typeform': '/compare/typeform',
      '/opnform-vs-youform': '/compare',
    }

    for (const [legacyPath, canonicalPath] of Object.entries(redirects)) {
      expect(pathIsInSitemapExclude(legacyPath), `${legacyPath} should be excluded from the sitemap`).toBe(true)
      expect(NOINDEX_ROUTE_RULE_PATTERNS, `${legacyPath} redirects, so it must not be noindexed`).not.toContain(legacyPath)

      expect(LEGACY_MARKETING_REDIRECTS[legacyPath]).toBe(canonicalPath)
      expect(nuxtConfig).not.toMatch(new RegExp(`['"]${escapeRegExp(legacyPath)}['"]:\\s*\\{[^\\n]*?redirect:`))
      expect(pathIsInSitemapExclude(canonicalPath), `${canonicalPath} must stay indexable`).toBe(false)
    }
  })

  it('moves the webhook guides, the one that echoed NotionForms included, to the webhooks page in one hop', () => {
    // The guide merged into /features/webhooks on 2026-11-26 (helpful content
    // verdict "merge"), so the NotionForms slug follows it there directly.
    const canonicalPath = '/features/webhooks'
    for (const legacyPath of [
      '/integrations/how-to-trigger-a-webhook-on-a-new-notion-form-submission',
      '/integrations/how-to-trigger-a-webhook-on-a-new-form-submission',
    ]) {
      expect(LEGACY_MARKETING_REDIRECTS[legacyPath]).toBe(canonicalPath)
      expect(canonicalMarketingLocation(`https://formy.co.il${legacyPath}?utm_source=x`)).toBe(`${canonicalPath}?utm_source=x`)
      expect(pathIsInSitemapExclude(legacyPath)).toBe(true)
      expect(PUBLISHED_INTEGRATION_PATHS).not.toContain(legacyPath)
    }
    expect(PUBLISHED_INTEGRATION_PATHS.some(path => path.includes('notion-form') || path.includes('webhook'))).toBe(false)
    expect(pathIsInSitemapExclude(canonicalPath)).toBe(false)
  })

  it('does not block the marketing pages that should be indexable', () => {
    // No type hub has been indexable since the 2026-11-05 hub merges.
    const sampleIndexablePaths = [
      ...INDEXABLE_STATIC_MARKETING_PATHS,
      ...solutionPages.map((page) => `/solutions/${page.slug}`).filter((path) => !isNoindexedMarketingPath(path)),
      `/templates/industries/${firstSlug(templateIndustries, isPrunedTemplateIndustrySlug)}`,
      '/templates/example-template-slug',
      '/integrations/example-integration-slug',
    ]

    for (const path of sampleIndexablePaths) {
      expect(pathIsInSitemapExclude(path), `${path} should not be excluded from sitemap`).toBe(false)
      expect(pathIsDisallowedByProductionRobots(path), `${path} should not be disallowed by robots.txt`).toBe(false)
    }
  })

  it('keeps every static marketing sitemap URL backed by a Nuxt page file', () => {
    for (const path of INDEXABLE_STATIC_MARKETING_PATHS) {
      const pageFile = staticPathToPageFile(path)

      expect(existsSync(resolve(clientRoot, pageFile)), `${path} should resolve to ${pageFile}`).toBe(true)
    }
  })

  it('classifies every registered page, including tokenized utility routes', () => {
    const walk = (directory: string): string[] => readdirSync(resolve(clientRoot, directory), { withFileTypes: true })
      .flatMap((entry) => entry.isDirectory()
        ? walk(`${directory}/${entry.name}`)
        : [`${directory}/${entry.name}`])

    const unclassified = walk('pages')
      .filter((file) => file.endsWith('.vue') && !file.includes('[...'))
      .map((file) => file.replace(/^pages/, '').replace(/\.vue$/, '').replace(/\/index$/, '') || '/')
      .filter((route) => {
        const sample = route.replace(/\[[^\]]+\]/g, 'example')
        if (pathIsInSitemapExclude(sample)) return false
        // A hub that exists only once its data does (/reports) is registered
        // with its family rather than as a static sitemap URL.
        if (!route.includes('[')) return !INDEXABLE_STATIC_MARKETING_PATHS.includes(route) && !INDEXABLE_DYNAMIC_ROUTE_FAMILIES.includes(route)
        return !pathIsIndexableMarketingRoute(sample) && !/^\/forms\/[^/]+$/.test(sample)
      })

    expect(unclassified).toEqual([])
    expect(sitemap.excludeAppSources).toBe(true)
    expect(sitemap.defaults).not.toHaveProperty('lastmod')
  })

  it('matches excluded paths with a trailing slash or query, without swallowing siblings', () => {
    for (const route of ['/login', '/forms/example/edit', '/templates/my-templates', '/templates/types/quiz_forms', '/signing/token']) {
      expect(pathIsInSitemapExclude(`${route}/?ref=example`), route).toBe(true)
    }
    expect(pathMatchesPattern('/password', '/password/**')).toBe(true)
    expect(pathMatchesPattern('/password-reset', '/password/**')).toBe(false)
    expect(pathIsInSitemapExclude('/forms/create-my-survey')).toBe(false)
  })

  it('keeps robots rules at route boundaries and implements robots wildcards and end anchors', () => {
    for (const path of ['/forms/create', '/forms/example/edit', '/templates/my-templates', '/signing/token']) {
      for (const suffix of ['', '/', '?ref=example']) {
        expect(pathIsDisallowedByProductionRobots(`${path}${suffix}`), `${path}${suffix}`).toBe(true)
      }
    }
    for (const path of ['/forms/create-my-survey', '/forms/sample/editor-feedback', '/templates/my-templates-example']) {
      expect(pathIsDisallowedByProductionRobots(path), path).toBe(false)
    }
    expect(pathMatchesRobotsRule('/forms/a/b/edit', '/forms/*/edit$')).toBe(true)
    expect(pathMatchesRobotsRule('/forms/a/edit?mode=1', '/forms/*/edit$')).toBe(false)
    expect(pathMatchesRobotsRule('/forms/a/edit?mode=1', '/forms/*/edit?')).toBe(true)
  })

  it.each([
    ['/register', 'noindex, follow', '?redirect=/templates/donation-form-template?ref%3Dcompare_jotform&template=donation-form-template'],
    ['/login', 'noindex, follow', '?ref=home_hero_primary'],
    ['/report-abuse', 'noindex, nofollow', '?form=example-form'],
    ['/report-content', 'noindex, nofollow', '?form=example-form'],
    ['/forms/create/guest', 'noindex, nofollow', '?template=donation-form-template&ref=home'],
  ])('lets crawlers read noindex on %s without making it marketing content', (path, robots, query) => {
    for (const suffix of ['', '/', query, `/${query}`]) {
      const url = `${path}${suffix}`
      expect(pathIsDisallowedByProductionRobots(url), url).toBe(false)
      expect(getCrawlableNoindexRobots(url), url).toBe(robots)
      expect(pathIsInSitemapExclude(url), url).toBe(true)
      expect(pathIsIndexableMarketingRoute(url), url).toBe(false)
    }
  })

  it('does not open private descendants or override respondent form consent', () => {
    for (const path of [
      '/register/child', '/login/child', '/report-abuse/child', '/report-content/child',
      '/forms/create', '/forms/create/guest/child', '/forms/create/guestbook',
    ]) {
      for (const suffix of ['', '/', '?ref=example']) {
        expect(pathIsDisallowedByProductionRobots(`${path}${suffix}`), `${path}${suffix}`).toBe(true)
        expect(getCrawlableNoindexRobots(`${path}${suffix}`), `${path}${suffix}`).toBeNull()
      }
    }
    for (const path of ['/forms/register', '/forms/login', '/forms/create-a-survey', '/register-next', '/pricing']) {
      expect(pathIsDisallowedByProductionRobots(path), path).toBe(false)
      expect(getCrawlableNoindexRobots(path), path).toBeNull()
    }
  })

  it('only adds entry-page exceptions to first-party production robots', () => {
    const excludedPolicies = [
      buildRobotsTxt({ env: 'local', origin: 'https://preview.formy.co.il' }),
      buildRobotsTxt({ env: 'local', origin: 'https://forms.customer.example.com', formsOnly: true }),
      buildRobotsTxt({ env: 'production', allowEntryCrawling: false }),
    ]
    for (const robots of excludedPolicies) {
      for (const path of Object.keys(CRAWLABLE_NOINDEX_ENTRY_ROBOTS)) {
        for (const suffix of ['$', '?', '/$', '/?']) {
          expect(robots.split('\n')).not.toContain(`Allow: ${path}${suffix}`)
        }
      }
    }
  })

  it.each([
    ['/page', ['/p'], ['/'], false],
    ['/folder/page', ['/folder'], ['/folder'], false],
    ['/page.htm', ['/page'], ['/*.htm'], true],
    ['/page.php5', ['/page'], ['/*.ph'], false],
    ['/', ['/$'], ['/'], false],
    ['/page.htm', ['/$'], ['/'], true],
    ['/page', ['/'], ['/*'], false],
    ['/forms/create/guest/child', ['/forms/create/guest'], ['/forms/create/guest/child'], true],
    ['/pricing', [], ['/admin'], false],
  ])('uses longest-match precedence and Allow on ties for %s (%j / %j)', (path, allow, disallow, expected) => {
    expect(pathIsDisallowedByRobotsRules(path, { allow, disallow })).toBe(expected)
  })

  it('keeps every legacy marketing redirect excluded and points it directly to a live destination', () => {
    // A destination is indexable, or a live page out of the index for now
    // ("noindex, follow"): a translated template skeleton waiting for its
    // rewrite, or a feature page waiting for its product (allowNoindexTarget
    // in the helpful content verdicts). Never a redirect or a retired page.
    for (const [source, destination] of Object.entries(LEGACY_MARKETING_REDIRECTS)) {
      expect(pathIsInSitemapExclude(source), source).toBe(true)
      const liveNoindexed = NOINDEXED_TEMPLATE_PATHS.includes(destination) || isNoindexedMarketingPath(destination)
      expect(pathIsIndexableMarketingRoute(destination) || liveNoindexed, destination).toBe(true)
      expect(LEGACY_MARKETING_REDIRECTS).not.toHaveProperty(destination)
      expect(RETIRED_MARKETING_PATHS, destination).not.toContain(destination)
    }
  })

  it('keeps static feature pages declared in the sitemap contract', () => {
    const featurePagePaths = readdirSync(resolve(clientRoot, 'pages/features'))
      .filter((fileName) => fileName.endsWith('.vue'))
      .map((fileName) => (fileName === 'index.vue' ? '/features' : `/features/${fileName.replace(/\.vue$/, '')}`))
      .sort()
    // A feature page out of the index for now (NOINDEXED_MARKETING_PAGES)
    // stays live but leaves the sitemap.
    const noindexed = featurePagePaths.filter((path) => isNoindexedMarketingPath(path))
    for (const path of noindexed) expect(pathIsInSitemapExclude(path), path).toBe(true)

    expect(INDEXABLE_STATIC_MARKETING_PATHS).toEqual(expect.arrayContaining(featurePagePaths.filter((path) => !noindexed.includes(path))))
  })

  it('keeps static template marketing pages declared in the sitemap contract', () => {
    const nonMarketingTemplatePages = new Set(['[slug].vue', 'index.vue', 'my-templates.vue'])
    const templateMarketingPagePaths = readdirSync(resolve(clientRoot, 'pages/templates'))
      .filter((fileName) => fileName.endsWith('.vue'))
      .filter((fileName) => !nonMarketingTemplatePages.has(fileName))
      .map((fileName) => `/templates/${fileName.replace(/\.vue$/, '')}`)
      .sort()

    expect(INDEXABLE_STATIC_MARKETING_PATHS).toEqual(expect.arrayContaining(templateMarketingPagePaths))
  })

  it('keeps every standalone tools page declared in the sitemap contract', () => {
    // The /tools/* family is product-led SEO. A new tool page added under
    // pages/tools/ without a STATIC_MARKETING_SITEMAP_ENTRIES entry would ship
    // live and indexable but ORPHANED from the XML + HTML sitemap (no inbound
    // sitemap link), capping it at permanent 0 impressions. Mirror the
    // features/templates coverage guards so the tools family can never regress
    // (this caught /tools/price-quote-generator landing un-wired).
    const toolsPagePaths = readdirSync(resolve(clientRoot, 'pages/tools'))
      .filter((fileName) => fileName.endsWith('.vue'))
      .map((fileName) => (fileName === 'index.vue' ? '/tools' : `/tools/${fileName.replace(/\.vue$/, '')}`))
      .sort()

    expect(INDEXABLE_STATIC_MARKETING_PATHS).toEqual(expect.arrayContaining(toolsPagePaths))
  })

  it('gives every static marketing sitemap URL a Hebrew label in the HTML sitemap', () => {
    // pages/sitemap.vue renders the human/crawler HTML sitemap and maps each
    // STATIC_MARKETING_SITEMAP_ENTRIES URL through STATIC_LABELS, falling back to
    // the raw English URL when a label is missing. A missing label silently
    // degrades the anchor text and UX to e.g. '/tools/reserve-duty-calculator'.
    // Assert every static entry has a localized label so the HTML sitemap never
    // regresses to bare URLs.
    const htmlSitemapSource = readClientFile('pages/sitemap.vue')

    for (const path of INDEXABLE_STATIC_MARKETING_PATHS) {
      expect(htmlSitemapSource, `pages/sitemap.vue STATIC_LABELS is missing a Hebrew label for ${path}`).toContain(`'${path}':`)
    }
  })

  it('keeps every static marketing page source SEO-ready', () => {
    for (const path of INDEXABLE_STATIC_MARKETING_PATHS) {
      const pageFile = staticPathToPageFile(path)
      const pageSource = readClientFile(pageFile)
      const h1Source = readClientFile(staticPathToH1SourceFile(path))

      expect(h1Source, `${path} should have exactly one source h1`).toMatch(/<h1\b/)
      expect((h1Source.match(/<h1\b/g) || []).length, `${path} should not define multiple source h1 tags`).toBe(1)
      expect(pageSource, `${path} should call useOpnSeoMeta`).toContain('useOpnSeoMeta({')
    }
  })

  it('allows indexing only on the production host', () => {
    expect(shouldIndexDeployment({ env: 'local', host: 'formy.co.il', appUrl: '' })).toBe(true)
    expect(shouldIndexDeployment({ env: 'production', host: 'www.formy.co.il', appUrl: 'https://formy.co.il' })).toBe(true)
    expect(shouldIndexDeployment({ env: 'production', host: 'preview.amplifyapp.com', appUrl: 'https://formy.co.il' })).toBe(false)
    expect(shouldIndexDeployment({ env: 'local', host: 'localhost:3000', appUrl: 'https://formy.co.il' })).toBe(false)
    expect(shouldIndexDeployment({ env: 'production', host: '', appUrl: 'https://formy.co.il' })).toBe(true)
    expect(shouldIndexDeployment({ env: 'production', host: 'formy-alb-27702887.us-east-1.elb.amazonaws.com', appUrl: 'https://formy.co.il' })).toBe(true)
    expect(shouldIndexDeployment({ env: 'dev', host: 'formy-alb-27702887.us-east-1.elb.amazonaws.com', appUrl: 'https://formy.co.il' })).toBe(true)
  })

  it('blocks robots.txt on preview hosts even when the build env is production', () => {
    const previewDeployment = { env: 'production', host: 'preview.amplifyapp.com', appUrl: 'https://formy.co.il' }
    const productionDeployment = { env: 'production', host: 'formy.co.il', appUrl: 'https://formy.co.il' }

    expect(getRobotsTxtEnv(previewDeployment)).toBe('local')
    expect(getRobotsTxtEnv(productionDeployment)).toBe('production')
    expect(buildRobotsTxt({ env: getRobotsTxtEnv(previewDeployment), origin: previewDeployment.appUrl }).split('\n'))
      .toContain('Disallow: /')
  })

  it.each([
    '[::1]:3000',
    '::1',
    '0:0:0:0:0:0:0:1',
    'http://[::1]:3000',
    '[::ffff:127.0.0.1]:3000',
    '127.0.0.2',
    '10.0.0.5',
    '192.168.1.2',
    '172.16.0.2',
    '[fd00::1]:3000',
    'localhost.',
    'demo.localhost',
    'staging.formy.co.il',
    'dev.formy.co.il',
    'preview-42.formy.co.il',
    'project.pages.dev',
  ])('blocks the non-production request host %s despite production config', (host) => {
    expect(shouldIndexDeployment({ env: 'production', host, appUrl: 'https://formy.co.il' })).toBe(false)
  })

  it('normalizes public hosts and never emits a relative sitemap directive', () => {
    expect(normalizeIndexHost('HTTPS://FORMY.CO.IL.:443/path')).toBe('formy.co.il')
    expect(normalizeIndexHost('formy.co.il:443, internal-proxy')).toBe('formy.co.il')
    expect(normalizeIndexHost('[::1]:3000')).toBe('::1')
    expect(buildRobotsTxt({ env: 'production', origin: '/' })).not.toContain('Sitemap:')
    expect(buildRobotsTxt({ env: 'production', origin: 'https://formy.co.il/?utm_source=test' }))
      .toContain('Sitemap: https://formy.co.il/sitemap.xml')
  })

  it('includes localized template detail pages in the sitemap', async () => {
    await withNetworkDenied(async () => {
      const urls = await sitemap.urls()
      const sitemapPaths = urls.map((entry) => entry.url)

      expect(sitemapPaths).toContain('/templates/product-feedback-feature-evaluation-survey-template')
      expect(sitemapPaths).toContain('/templates/employee-onboarding-form-template')
      // A translated skeleton is out of the index until its rewrite (2026-11-26).
      expect(sitemapPaths).not.toContain('/templates/client-inquiry-service-request-form-template')
      // The contact-form page, back in the index since 2026-12-03 (owner's item 108).
      expect(sitemapPaths).toContain('/templates/simple-contact-form-template')

      for (const templateSlug of affectedIndexedTemplateSlugs) {
        expect(sitemapPaths).toContain(`/templates/${templateSlug}`)
        expect(sitemapPaths.filter((path) => path === `/templates/${templateSlug}`)).toHaveLength(1)
      }
    })
  }, 10000)

  it('emits every indexable local marketing URL family in the XML sitemap', async () => {
    await withNetworkDenied(async () => {
      const urls = await sitemap.urls()
      const sitemapPaths = urls.map((entry) => entry.url)
      const uniquePaths = new Set(sitemapPaths)

      expect(uniquePaths.size, 'sitemap should not emit duplicate URLs').toBe(sitemapPaths.length)

      for (const entry of urls) {
        // A URL without its own known content date is still sitemap-eligible.
        // Never require a fabricated date just to keep that URL discoverable.
        if (entry.lastmod !== null) {
          expect(entry.lastmod, `${entry.url} should have a valid lastmod`).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/))
        }
      }

      for (const entry of STATIC_MARKETING_SITEMAP_ENTRIES) {
        expect(sitemapPaths, `missing static sitemap URL ${entry.url}`).toContain(entry.url)
      }

      for (const page of solutionPages) {
        const path = `/solutions/${page.slug}`
        // A solution page the audit noindexed leaves the sitemap (NOINDEXED_MARKETING_PAGES).
        if (isNoindexedMarketingPath(path)) expect(sitemapPaths).not.toContain(path)
        else expect(sitemapPaths, `missing solution sitemap URL ${page.slug}`).toContain(path)
      }

      // Comparison and blog URLs are emitted by getStaticMarketingUrls() in
      // sitemap.js. They are high-value money/content families (every /compare/*
      // page is a competitor-intent landing page) but, unlike solutions/types/
      // industries, had no sitemap-presence guard. A refactor of that helper could
      // silently drop a whole family from the XML sitemap — turning indexable money
      // pages into permanently undiscoverable "0-impression" URLs (SEO task 48).
      // Pin every comparison and blog URL so that regression fails the build.
      for (const page of indexableComparePages) {
        expect(sitemapPaths, `missing comparison sitemap URL ${page.slug}`).toContain(`/compare/${page.slug}`)
      }

      for (const post of blogPosts) {
        const path = `/blog/${post.slug}`
        // A guide waiting for a professional's review leaves the sitemap (NOINDEXED_MARKETING_PAGES).
        if (isNoindexedMarketingPath(path)) expect(sitemapPaths).not.toContain(path)
        else expect(sitemapPaths, `missing blog sitemap URL ${post.slug}`).toContain(path)
      }

      for (const type of Object.values(templateTypes)) {
        if (isPrunedTemplateTypeSlug(type.slug)) {
          expect(sitemapPaths, `pruned template type still in sitemap: ${type.slug}`)
            .not.toContain(`/templates/types/${type.slug}`)
          continue
        }
        expect(sitemapPaths, `missing template type sitemap URL ${type.slug}`).toContain(`/templates/types/${type.slug}`)
      }

      for (const industry of Object.values(templateIndustries)) {
        if (isPrunedTemplateIndustrySlug(industry.slug)) {
          expect(sitemapPaths, `pruned template industry still in sitemap: ${industry.slug}`)
            .not.toContain(`/templates/industries/${industry.slug}`)
          continue
        }
        expect(sitemapPaths, `missing template industry sitemap URL ${industry.slug}`).toContain(`/templates/industries/${industry.slug}`)
      }
    })
  }, 10000)

  it('lists exactly the bundled integration guides', async () => {
    await withNetworkDenied(async () => {
      const urls = await sitemap.urls()
      const integrationPaths = urls
        .map((entry) => entry.url)
        .filter((path) => path.startsWith('/integrations/'))

      expect(integrationPaths.sort()).toEqual([...PUBLISHED_INTEGRATION_PATHS].sort())
    })
  }, 10000)


  // 2026-07-30: rows 8+44 noindexed 51 /templates/types hubs and dropped them from
  // the sitemap, but the production deploy smoke still named one of them as a
  // must-be-indexable canary. The gate went red and blocked every deploy. The
  // workflow lives outside the Nuxt app, so nothing linked the two facts.
  // 2026-11-05: the hub merges left no type hub in the index, and the smoke's
  // canary moved to the HR industry hub, where the last one 301s
  // (docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md).
  it('never lets the production deploy smoke assert a template page or hub the sitemap leaves out', () => {
    const workflow = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.github/workflows/deploy-prod.yml')
    expect(existsSync(workflow), 'deploy-prod.yml should exist').toBe(true)

    const asserted = [
      ...readFileSync(workflow, 'utf8').matchAll(/\/templates\/(?:(?:types|industries)\/)?[A-Za-z0-9_-]+/g),
    ].map((match) => match[0])
    expect(asserted.filter((path) => /^\/templates\/(?:types|industries)\/./.test(path)).length, 'the smoke should still exercise a template hub').toBeGreaterThan(0)

    // Pruned, noindexed, redirected and retired pages alike leave the sitemap.
    const excluded = asserted.filter((path) => pathIsInSitemapExclude(path))
    expect(
      excluded,
      `deploy-prod.yml asserts ${excluded[0] ?? ''} is indexable, but the sitemap leaves it out`,
    ).toEqual([])
  })


  // Same root cause as the test above, second half: rows 8+44 shrank the
  // /templates/types family from 96 to 45, but the deploy smoke still demanded
  // at least 90 of them in the sitemap, so the gate stayed red. Lock the floor
  // to the contract so CI reports the drift instead of a failed production
  // deploy.
  it('keeps the deploy sitemap floor for template-type hubs in step with the prune list', () => {
    const workflow = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.github/workflows/deploy-prod.yml')
    const contents = readFileSync(workflow, 'utf8')

    const declared = contents.match(/'template type URLs':\s*(\d+)/)
    expect(declared, "deploy-prod.yml should still declare a 'template type URLs' floor").not.toBeNull()

    const keptTypeSlugs = Object.keys(templateTypes).filter((slug) => !isPrunedTemplateTypeSlug(slug))
    expect(
      Number(declared[1]),
      `deploy-prod.yml requires ${declared[1]} template-type URLs but the contract keeps ${keptTypeSlugs.length}`,
    ).toBe(keptTypeSlugs.length)
  })

  it('keeps the deploy sitemap floor for template-industry hubs in step with the prune list', () => {
    const workflow = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.github/workflows/deploy-prod.yml')
    const declared = readFileSync(workflow, 'utf8').match(/'template industry URLs':\s*(\d+)/)
    expect(declared, "deploy-prod.yml should still declare a 'template industry URLs' floor").not.toBeNull()

    const kept = Object.keys(templateIndustries).filter((slug) => !isPrunedTemplateIndustrySlug(slug))
    expect(
      Number(declared[1]),
      `deploy-prod.yml requires ${declared[1]} template-industry URLs but the contract keeps ${kept.length}`,
    ).toBe(kept.length)
  })

  it('never lets the production deploy smoke assert a template-industry hub this contract prunes', () => {
    const workflow = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.github/workflows/deploy-prod.yml')
    const asserted = [...readFileSync(workflow, 'utf8').matchAll(/\/templates\/industries\/([A-Za-z0-9_-]+)/g)].map(
      (match) => match[1],
    )
    expect(asserted.filter((slug) => isPrunedTemplateIndustrySlug(slug))).toEqual([])
  })

  it('keeps private application surfaces robots-blocked and sitemap-excluded', () => {
    const blockedControls = [
      '/admin',
      '/admin/users',
      '/home',
      '/forms/create',
      '/forms/example/edit',
      '/forms/example/show',
      '/forms/example/show/share',
      '/templates/my-templates',
      '/trash',
    ]

    for (const path of blockedControls) {
      expect(pathIsInSitemapExclude(path), `${path} should be excluded from sitemap`).toBe(true)
      expect(pathIsDisallowedByProductionRobots(path), `${path} should be disallowed by robots.txt`).toBe(true)
    }
  })
})