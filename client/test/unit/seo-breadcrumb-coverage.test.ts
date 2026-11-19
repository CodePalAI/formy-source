import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { STATIC_MARKETING_SITEMAP_ENTRIES } from '../../lib/seo/indexability-contract.js'

// SEO-100 task 87 — "Breadcrumbs on 100% of content pages".
//
// BreadcrumbList is the one rich result Google still renders for deep
// template / blog / feature hierarchies, so every indexable content page must
// emit one. Two delivery mechanisms are in use today and both count as
// coverage:
//   1. `breadcrumbs:` option on useOpnSeoMeta (templates, features,
//      integrations, the legal/static pages) → shared builder in
//      lib/seo/serp-appearance.js emits a `formy-breadcrumbs-jsonld` script.
//   2. A hand-built `'@type': 'BreadcrumbList'` node passed via `extraJsonLd`
//      (blog, compare, solutions, pricing) — these add an `@id` so the WebPage
//      node can reference the trail.
//
// This contract scans the real page files (the source of truth that ships to
// production) so a newly added content page that forgets its breadcrumb fails
// here instead of silently degrading SERP appearance.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const readClientFile = (relativePath: string) =>
  readFileSync(resolve(clientRoot, relativePath), 'utf8')

// The homepage is the breadcrumb root itself — Google does not expect (and the
// SERP does not render) a BreadcrumbList for the site root.
const BREADCRUMB_EXEMPT_PATHS = new Set(['/'])

// Map an indexable marketing path to the Nuxt page file that renders it.
const staticPathToPageFile = (path: string): string => {
  if (path === '/') return 'pages/index.vue'
  const segments = path.replace(/^\/+|\/+$/g, '').split('/')
  const directPageFile = `pages/${segments.join('/')}.vue`
  if (existsSync(resolve(clientRoot, directPageFile))) return directPageFile
  return `pages/${segments.join('/')}/index.vue`
}

// Every dynamic content route renders through one of these `[slug]` templates.
// They are not in STATIC_MARKETING_SITEMAP_ENTRIES (their URLs are generated),
// so they are asserted explicitly.
const DYNAMIC_CONTENT_PAGE_FILES = [
  'pages/templates/[slug].vue',
  'pages/templates/industries/[slug].vue',
  'pages/templates/types/[slug].vue',
  'pages/blog/[slug].vue',
  'pages/compare/[slug].vue',
  'pages/solutions/[slug].vue',
  'pages/integrations/[slug].vue',
]

const emitsBreadcrumb = (source: string): boolean =>
  /\bbreadcrumbs\s*:/.test(source) || source.includes('BreadcrumbList')

describe('breadcrumb coverage contract (SEO-100 task 87)', () => {
  const indexableStaticPaths = STATIC_MARKETING_SITEMAP_ENTRIES.map((entry) => entry.url)

  it('scans a meaningful population of indexable pages (guards against an empty sweep)', () => {
    expect(indexableStaticPaths.length).toBeGreaterThan(30)
    expect(DYNAMIC_CONTENT_PAGE_FILES.length).toBeGreaterThanOrEqual(7)
  })

  it('emits a BreadcrumbList on every indexable static marketing page (except the home root)', () => {
    const missing: string[] = []
    for (const path of indexableStaticPaths) {
      if (BREADCRUMB_EXEMPT_PATHS.has(path)) continue
      const pageFile = staticPathToPageFile(path)
      expect(existsSync(resolve(clientRoot, pageFile)), `no page file for ${path}`).toBe(true)
      if (!emitsBreadcrumb(readClientFile(pageFile))) missing.push(`${path} (${pageFile})`)
    }
    expect(missing, `indexable pages missing a BreadcrumbList: ${missing.join(', ')}`).toEqual([])
  })

  it('emits a BreadcrumbList on every dynamic content page template', () => {
    const missing: string[] = []
    for (const pageFile of DYNAMIC_CONTENT_PAGE_FILES) {
      expect(existsSync(resolve(clientRoot, pageFile)), `missing page file ${pageFile}`).toBe(true)
      if (!emitsBreadcrumb(readClientFile(pageFile))) missing.push(pageFile)
    }
    expect(missing, `dynamic content templates missing a BreadcrumbList: ${missing.join(', ')}`).toEqual([])
  })

  it('keeps the home root deliberately breadcrumb-free (it is the trail root, not a crumb)', () => {
    expect(emitsBreadcrumb(readClientFile('pages/index.vue'))).toBe(false)
  })
})
