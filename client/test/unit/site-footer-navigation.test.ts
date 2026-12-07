import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { blogPosts } from '../../data/seo/blog-posts.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { SOCIAL_PROFILES, SOCIAL_PROFILE_URLS } from '../../data/social-profiles.js'
import { ownTemplateContentHe } from '../support/template-content.js'
import templateIndustries from '../../data/forms/templates/industries.json'
import {
  INDEXABLE_STATIC_MARKETING_PATHS,
  ROUTE_NAMES_WITH_OWN_FOOTER,
  pathIsIndexableMarketingRoute,
  routeRendersSharedSiteFooter,
} from '../../lib/seo/indexability-contract.js'

// The licence notice and source offer (AGPL §5(d), §13): linked from every
// page on purpose, but noindexed.
const LICENCE_NOTICE_PATH = '/open-source'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const readClientFile = (relativePath: string) => readFileSync(resolve(clientRoot, relativePath), 'utf8')

const siteFooterSource = readClientFile('components/global/SiteFooter.vue')
const navbarSource = readClientFile('components/global/Navbar.vue')
const defaultLayoutSource = readClientFile('layouts/default.vue')

const linkTargets = (source: string, marker: string) => {
  const start = source.indexOf(marker)
  expect(start, `expected to find ${marker}`).toBeGreaterThan(-1)
  const block = source.slice(start)
  return [...block.matchAll(/\{\s*to:\s*'(\/[^']*)'/g)].map((match) => match[1])
}

const footerLinks = linkTargets(siteFooterSource, 'const linkGroups =')
const mobileNavLinks = linkTargets(navbarSource, 'const mobilePrimaryLinks =')

const templateSlugs = new Set(Object.keys(ownTemplateContentHe))

// A footer that ships on every marketing URL must never point at a route that
// does not resolve — one typo would become a site-wide broken link.
const routeResolves = (path: string) => {
  if (INDEXABLE_STATIC_MARKETING_PATHS.includes(path) || path === LICENCE_NOTICE_PATH) {
    const segments = path.replace(/^\/+/, '').split('/')
    return existsSync(resolve(clientRoot, `pages/${segments.join('/')}.vue`)) ||
      existsSync(resolve(clientRoot, `pages/${segments.join('/')}/index.vue`))
  }

  const [, family, slug] = path.split('/')
  if (family === 'blog') return blogPosts.some((post: { slug: string }) => post.slug === slug)
  if (family === 'solutions') return solutionPages.some((page: { slug: string }) => page.slug === slug)
  if (family === 'compare') return comparisonPages.some((page: { slug: string }) => page.slug === slug)
  // The HR hub took the footer link of /solutions/hr-forms-and-recruitment on 26 Nov 2026.
  if (family === 'templates' && slug === 'industries') return Object.hasOwn(templateIndustries, path.split('/')[3] ?? '')
  if (family === 'templates') return templateSlugs.has(slug)
  return false
}

describe('indexable marketing route contract', () => {
  it('recognises the public marketing surfaces', () => {
    const marketingPaths = [
      '/features',
      '/features/digital-signature',
      '/pricing',
      '/templates',
      '/templates/form-101',
      '/templates/industries/human_resources_forms',
      '/templates/industries/real-estate',
      '/templates/israeli-government-forms',
      '/blog',
      '/blog/free-digital-signature',
      '/tools',
      '/tools/signature-maker',
      '/solutions/digital-forms',
      '/compare',
      '/compare/google-forms',
      '/integrations',
      '/about',
      '/privacy-policy',
    ]

    for (const path of marketingPaths) {
      expect(pathIsIndexableMarketingRoute(path), `${path} should be an indexable marketing route`).toBe(true)
    }
  })

  it('excludes auth, app and noindexed routes that share the default layout', () => {
    const nonMarketingPaths = [
      '/login',
      '/register',
      '/home',
      '/admin',
      '/setup',
      '/welcome',
      '/verify',
      '/trash',
      '/forms/abc/edit',
      '/forms/abc/show/submissions',
      '/subscriptions/success',
      '/redirect/billing-portal',
      '/report-abuse',
      '/report-content',
      '/templates/my-templates',
      '/industry',
      '/opnform-vs-tally',
      '/blog/how-to-create-form-101-online',
      '/templates/leave-request-form-template-1',
      '/templates/types/legal_forms',
      '/templates/industries/healthcare_forms',
      '/definitely-not-a-route',
    ]

    for (const path of nonMarketingPaths) {
      expect(pathIsIndexableMarketingRoute(path), `${path} must not render marketing chrome`).toBe(false)
    }
  })

  it('skips the shared footer only on pages that already render their own', () => {
    for (const name of ROUTE_NAMES_WITH_OWN_FOOTER) {
      expect(
        routeRendersSharedSiteFooter({ path: '/templates/form-101', name }),
        `${name} renders TemplatePageFooter and must not get a second footer`,
      ).toBe(false)
    }

    // Static pages that shadow /templates/[slug] do NOT render TemplatePageFooter,
    // so they must still receive the shared footer.
    expect(routeRendersSharedSiteFooter({
      path: '/templates/israeli-government-forms',
      name: 'templates-israeli-government-forms',
    })).toBe(true)
    expect(routeRendersSharedSiteFooter({ path: '/blog/free-digital-signature', name: 'blog-slug' })).toBe(true)
    expect(routeRendersSharedSiteFooter({ path: '/login', name: 'login' })).toBe(false)
    // The partner program and its terms, indexed since 2026-10-18.
    expect(routeRendersSharedSiteFooter({ path: '/partners', name: 'partners' })).toBe(true)
    expect(routeRendersSharedSiteFooter({ path: '/partners/', name: 'partners' })).toBe(true)
    expect(routeRendersSharedSiteFooter({ path: '/partners/terms', name: 'partners-terms' })).toBe(true)
    // Noindexed on purpose, but still a marketing page with legal links.
    expect(routeRendersSharedSiteFooter({ path: '/open-source', name: 'open-source' })).toBe(true)
  })
})

describe('site-wide footer', () => {
  it('is mounted by the default layout behind the shared route gate', () => {
    expect(defaultLayoutSource).toContain('<SiteFooter')
    expect(defaultLayoutSource).toContain('routeRendersSharedSiteFooter')
  })

  it('ships a substantial block of crawlable internal links', () => {
    expect(footerLinks.length).toBeGreaterThanOrEqual(20)
    expect(new Set(footerLinks).size).toBe(footerLinks.length)
  })

  it('only links to indexable marketing routes that resolve', () => {
    for (const target of footerLinks) {
      if (target !== LICENCE_NOTICE_PATH) {
        expect(pathIsIndexableMarketingRoute(target), `${target} is not an indexable marketing route`).toBe(true)
      }
      expect(routeResolves(target), `${target} does not resolve to a real page`).toBe(true)
    }
  })

  it('groups its links by job, with the help and learning hubs in a group of their own', () => {
    const groups = [...siteFooterSource.matchAll(/id: '([a-z]+)',\s*title: '([^']+)'/g)].map((match) => ({ id: match[1], title: match[2] }))
    expect(groups.map((group) => group.id)).toEqual(['product', 'signature', 'gov', 'solutions', 'learn', 'company'])
    for (const group of groups) expect(group.title, group.id).toMatch(/[\u0590-\u05FF]|^Formy$/)
    const learn = linkTargets(siteFooterSource.slice(siteFooterSource.indexOf("id: 'learn'")), "links: [")
    expect(learn.slice(0, 5)).toEqual(['/help', '/guides', '/videos', '/blog', '/developers'])
  })

  it('links the partner program and its terms from the company group', () => {
    const company = linkTargets(siteFooterSource.slice(siteFooterSource.indexOf("id: 'company'")), 'links: [')
    expect(company).toContain('/partners')
    expect(company).toContain('/partners/terms')
    expect(pathIsIndexableMarketingRoute('/partners/terms')).toBe(true)
  })

  it('names the author in the company group, next to the editorial policy', () => {
    const company = siteFooterSource.slice(siteFooterSource.indexOf("id: 'company'"))
    expect(company).toContain("{ to: '/authors/tomer-gal', label: 'תומר גל, כותב התוכן' }")
    expect(company).toContain("{ to: '/editorial-policy', label:")
  })

  it('links the English page from the company group with an English label marked as English', () => {
    const company = siteFooterSource.slice(siteFooterSource.indexOf("id: 'company'"))
    expect(company).toContain("{ to: '/hebrew-form-builder', label: 'Formy in English', lang: 'en' }")
    expect(siteFooterSource).toContain(':lang="link.lang"')
  })

  it('keeps every policy in the bottom bar, once, so the compact footer still has them', () => {
    const legal = linkTargets(siteFooterSource.slice(siteFooterSource.indexOf('const legalLinks ='), siteFooterSource.indexOf('const linkGroups =')), 'const legalLinks =')
    expect(legal).toEqual(['/privacy-policy', '/terms-conditions', '/refund-policy', '/security-policy', '/accessibility-statement'])
    for (const target of legal) {
      expect(footerLinks, `${target} is in the bottom bar and must not repeat in a group`).not.toContain(target)
      expect(routeResolves(target), `${target} does not resolve to a real page`).toBe(true)
    }
    expect(siteFooterSource).toContain("{ to: '/accessibility-statement', label: 'הצהרת נגישות' }")
  })

  it('links the licence notice, which keeps the footer but stays out of the index', () => {
    expect(footerLinks).toContain(LICENCE_NOTICE_PATH)
    expect(pathIsIndexableMarketingRoute(LICENCE_NOTICE_PATH)).toBe(false)
    expect(routeRendersSharedSiteFooter({ path: LICENCE_NOTICE_PATH, name: 'open-source' })).toBe(true)
  })

  it('does not link pages queued for a 301 merge by the digital-signature audit', () => {
    // docs/seo/audits/2026-07-30/seo-master-board-2026-07-30-row-1/url-mapping.csv
    const queuedForMerge = [
      '/solutions/digital-signature',
      '/solutions/digital-signature-for-business',
      '/blog/digital-signature-on-document',
      '/blog/signature-maker-guide',
      '/blog/digital-signature-benefits',
      '/blog/digital-signature-for-freelancers',
    ]

    for (const target of queuedForMerge) {
      expect(footerLinks, `${target} is slated for a 301 and must not be linked site-wide`).not.toContain(target)
    }
  })

  it('leaves exactly one footer component in the codebase', () => {
    // The old OpenFormFooter/LandingFooter pair shipped a second <footer> on
    // /compare/* and hid its whole marketing link list behind `self_hosted`,
    // which production reports true. Both are gone: SiteFooter is the only
    // sitewide footer, and TemplatePageFooter now delegates to it.
    for (const removed of [
      'components/pages/OpenFormFooter.vue',
      'components/landing/LandingFooter.vue',
    ]) {
      expect(existsSync(resolve(clientRoot, removed)), `${removed} must stay deleted`).toBe(false)
    }

    const stillReferenced = [
      'pages/index.vue',
      'components/pages/NotFoundForm.vue',
      'components/pages/auth/AuthScaffold.vue',
      'components/pages/templates/TemplatePageFooter.vue',
    ]

    for (const relativePath of stillReferenced) {
      const source = readClientFile(relativePath).toLowerCase()
      expect(source, `${relativePath} must not resurrect a deleted footer`).not.toContain('openformfooter')
      expect(source, `${relativePath} must not resurrect a deleted footer`).not.toContain('landingfooter')
    }
  })

  it('renders the brand social profiles declared for the Organization sameAs', () => {
    // Google corroborates the brand entity by matching crawlable profile links
    // against the JSON-LD `sameAs`, so the footer and the config read one list.
    expect(siteFooterSource).toContain("~/data/social-profiles.js")
    expect(SOCIAL_PROFILE_URLS).toContain('https://www.facebook.com/formy.co.il/')
    expect(SOCIAL_PROFILE_URLS).toContain('https://www.instagram.com/formy.co.il/')
    expect(SOCIAL_PROFILE_URLS).toContain('https://www.youtube.com/@formyil')
    expect(SOCIAL_PROFILE_URLS).toContain('https://www.linkedin.com/showcase/formyil/')

    for (const url of SOCIAL_PROFILE_URLS) {
      expect(url, `${url} must be an absolute https profile URL`).toMatch(/^https:\/\//)
    }
  })

  it('opens external profile links safely and names every icon-only link, new tab included', () => {
    expect(siteFooterSource).toContain('rel="noopener noreferrer"')
    expect(siteFooterSource).toContain(':aria-label="`${appName} ${profile.linkText} (נפתח בכרטיסייה חדשה)`"')

    for (const profile of SOCIAL_PROFILES) {
      expect(profile.linkText, `${profile.key} needs a Hebrew accessible-name phrase`).toBeTruthy()
    }
  })

  it('exposes the shared footer for pages that render it outside the default layout', () => {
    // /, /login, /register and the form 404 use layouts that mount no footer,
    // so they render SiteFooter directly rather than duplicating one.
    expect(readClientFile('pages/index.vue')).toContain('<LazySiteFooter')
    expect(readClientFile('components/pages/auth/AuthScaffold.vue')).toContain('<SiteFooter compact />')
    expect(readClientFile('components/pages/templates/TemplatePageFooter.vue')).toContain('<SiteFooter />')
  })

  it('lets the layout own the footer on indexable comparison pages', () => {
    // /compare and /compare/[slug] are indexable, so layouts/default.vue mounts
    // the shared footer for them. The pages must not render a second one.
    expect(defaultLayoutSource).toContain('routeRendersSharedSiteFooter')
    expect(routeRendersSharedSiteFooter({ path: '/compare', name: 'compare' })).toBe(true)

    for (const page of comparisonPages) {
      expect(
        routeRendersSharedSiteFooter({ path: `/compare/${page.slug}`, name: 'compare-slug' }),
        `/compare/${page.slug} must inherit the shared footer`,
      ).toBe(true)
    }

    for (const relativePath of ['pages/compare/index.vue', 'pages/compare/[slug].vue']) {
      expect(
        readClientFile(relativePath),
        `${relativePath} must not duplicate the layout footer`,
      ).not.toContain('<SiteFooter')
    }
  })
})

describe('navbar mobile primary navigation', () => {
  it('renders the primary hubs in a row that is visible below the md breakpoint', () => {
    // The desktop link group is `hidden md:flex`, i.e. display:none in the
    // viewport Google renders under mobile-first indexing. The mobile row is the
    // replacement and must be visible there, so it carries `md:hidden` and must
    // never be switched to a `hidden md:*` (desktop-only) or JS-gated variant.
    // The two switch at the same breakpoint, or a tablet gets neither; and the
    // row must not show from `md`, where the bar is one 4rem row; below `md`
    // the row adds to --site-navbar-height, which 36 pages pin their section
    // nav under (test/unit/site-navbar-height.test.ts).
    expect(navbarSource).toContain('navbar-mobile-links')
    expect(navbarSource).toMatch(/v-if="showMobilePrimaryNav"\s+class="md:hidden/)
    expect(navbarSource).toMatch(/class="hidden md:flex items-center gap-x-1 ms-auto"/)
    expect(navbarSource).toContain('pathIsIndexableMarketingRoute')
  })

  it('opens the grouped menu from one button between md and lg, where its groups do not fit', () => {
    const bar = navbarSource.slice(navbarSource.indexOf('class="hidden md:flex items-center gap-x-1 ms-auto"'))
    expect(bar.indexOf('<SiteNavSheet')).toBeGreaterThan(-1)
    expect(bar.indexOf('<SiteNavSheet')).toBeLessThan(bar.indexOf('<SiteNavMenu'))
    expect(bar.slice(bar.indexOf('<SiteNavSheet'), bar.indexOf('/>'))).toContain('class="lg:hidden"')
    expect(bar.slice(bar.indexOf('<SiteNavMenu'))).toMatch(/list-class="hidden items-center gap-x-1 lg:flex"/)
  })

  it('opens the whole grouped menu from the row, not only the hubs the row lists', () => {
    const row = navbarSource.slice(navbarSource.indexOf('v-if="showMobilePrimaryNav"'))
    expect(row.indexOf('<SiteNavSheet')).toBeGreaterThan(-1)
    expect(row.indexOf('<SiteNavSheet')).toBeLessThan(row.indexOf('navbar-mobile-links'))
  })

  it('only links to indexable marketing routes that resolve', () => {
    expect(mobileNavLinks.length).toBeGreaterThanOrEqual(5)
    for (const target of mobileNavLinks) {
      expect(pathIsIndexableMarketingRoute(target), `${target} is not an indexable marketing route`).toBe(true)
      expect(routeResolves(target), `${target} does not resolve to a real page`).toBe(true)
    }
  })

  it('stops gating the /pricing link on self_hosted', () => {
    // api/app/helpers.php:pricing_enabled() documents that pricing visibility is
    // "independent of the SELF_HOSTED flag". Production reports
    // self_hosted:true AND billing.enabled:true, so the old `&& !isSelfHosted`
    // removed the only site-wide link to an indexable, sitemapped page.
    const pricingLink = navbarSource.slice(
      navbarSource.indexOf("useFeatureFlag('billing.enabled')"),
      navbarSource.indexOf(":to=\"{ name: 'pricing' }\""),
    )
    expect(pricingLink).not.toContain('isSelfHosted')
  })
})
