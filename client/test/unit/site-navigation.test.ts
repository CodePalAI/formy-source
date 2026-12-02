import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { SITE_NAV_GROUPS, SITE_NAV_LINKS } from '../../data/site-navigation.js'
import {
  INDEXABLE_STATIC_MARKETING_PATHS,
  REDIRECTED_MARKETING_PATHS,
  pathIsIndexableMarketingRoute,
  pathIsInSitemapExclude,
} from '../../lib/seo/indexability-contract.js'

// The header menu (data/site-navigation.js, SEO + GEO plan item #11) is on
// every public page, so one bad target is a site-wide broken link, and one
// link too many is a site-wide link the page never needed.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const HEBREW = /[\u0590-\u05FF]/

const pageFileFor = (path: string) => {
  const route = path.replace(/^\/+/, '')
  return [`pages/${route}.vue`, `pages/${route}/index.vue`].find((file) => existsSync(resolve(clientRoot, file)))
}

describe('the header menu', () => {
  it('groups the hubs as product, solutions and resources, in Hebrew', () => {
    expect(SITE_NAV_GROUPS.map((group) => group.id)).toEqual(['product', 'solutions', 'resources'])
    for (const group of SITE_NAV_GROUPS) {
      expect(group.title, group.id).toMatch(HEBREW)
      expect(group.links.length, group.id).toBeGreaterThan(0)
      for (const link of group.links) {
        expect(link.label, link.to).toMatch(HEBREW)
        expect(link.description, link.to).toMatch(HEBREW)
        // One short line under the label, not a sentence of copy.
        expect(link.description.length, link.to).toBeLessThanOrEqual(60)
      }
    }
  })

  it('reaches every hub people look for in a header', () => {
    const targets = SITE_NAV_LINKS.map((link) => link.to)
    for (const hub of ['/features', '/integrations', '/templates', '/guides', '/help', '/videos', '/developers', '/changelog', '/solutions', '/compare', '/blog', '/tools']) {
      expect(targets, hub).toContain(hub)
    }
  })

  it('leaves the capabilities to the /features directory instead of listing them', () => {
    const capabilityPages = SITE_NAV_LINKS.filter((link) => link.to.startsWith('/features/'))
    expect(capabilityPages.map((link) => link.to)).toEqual(['/features/digital-signature', '/features/ai-form-builder'])
    expect(SITE_NAV_LINKS.length).toBeLessThanOrEqual(18)
  })

  it('links each page once, and only indexable pages that exist', () => {
    const targets = SITE_NAV_LINKS.map((link) => link.to)
    expect(new Set(targets).size).toBe(targets.length)
    for (const target of targets) {
      expect(INDEXABLE_STATIC_MARKETING_PATHS, `${target} is not in the sitemap`).toContain(target)
      expect(pathIsIndexableMarketingRoute(target), `${target} is not indexable`).toBe(true)
      expect(pathIsInSitemapExclude(target), `${target} is excluded from the sitemap`).toBe(false)
      expect(REDIRECTED_MARKETING_PATHS, `${target} redirects`).not.toContain(target)
      expect(pageFileFor(target), `${target} has no page file`).toBeDefined()
    }
  })

  it('names no form the Tax Authority requires an approved system for (Form 101)', () => {
    // docs/seo/form-101-employer-boundaries.mdx: a menu line must not read as an
    // offer to run the official electronic Form 101 process.
    for (const link of SITE_NAV_LINKS) expect(`${link.label} ${link.description}`, link.to).not.toMatch(/101/)
  })

  it('is what both headers render', () => {
    const navbar = read('components/global/Navbar.vue')
    const home = read('pages/index.vue')
    for (const source of [navbar, home]) {
      expect(source).toContain('<SiteNavMenu')
      expect(source).toContain('<SiteNavSheet')
    }
    for (const component of ['components/global/SiteNavMenu.vue', 'components/global/SiteNavSheet.vue']) {
      const source = read(component)
      expect(source, component).toContain("import { SITE_NAV_GROUPS } from '~/data/site-navigation.js'")
      // v-show keeps every link in the server-rendered HTML; v-if would drop them.
      expect(source, component).toMatch(/v-show="/)
      expect(source, component).not.toMatch(/<(?:div|ul)[^>]*\sv-if="open/)
      // components/landing/* get their styles inlined into the SSR <head>;
      // these do not, and the home page renders them above the fold.
      expect(source, component).not.toContain('<style')
    }
  })
})
