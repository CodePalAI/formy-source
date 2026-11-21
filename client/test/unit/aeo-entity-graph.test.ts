import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FORMY_DESCRIPTION_HE } from '../../data/formy-entity.js'
import {
  buildFormySoftwareApplicationCore,
  buildGlobalJsonLdGraph,
  formyOrganizationRef,
  formySoftwareApplicationId,
  formySoftwareApplicationRef,
} from '../../lib/seo/global-jsonld.js'
import { findDanglingIdReferences } from '../../lib/seo/serp-appearance.js'

/**
 * AEO pass of 2026-11-19 (docs/seo/decision-log/2026-11-19-aeo-entity-graph-and-measurement.md):
 * Formy is one product node, `<origin>/#software-application`, declared on every
 * page by the site-wide graph, and the page-level nodes point at it and at the
 * one Organization instead of declaring a second "Formy" of their own. Answer
 * engines read the explicit relationships between entities; a page that
 * declares its own unrelated "Formy" reads as a second product.
 */

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const ORIGIN = 'https://formy.co.il'
const graph = buildGlobalJsonLdGraph({ origin: ORIGIN })!
const nodeById = (id: string) => graph['@graph'].find((node: any) => node['@id'] === id)

describe('the site-wide graph declares the one product', () => {
  it('holds the Organization, the WebSite and the product, joined by @id', () => {
    const product = nodeById(`${ORIGIN}/#software-application`)
    expect(product).toEqual(buildFormySoftwareApplicationCore({ origin: ORIGIN }))
    expect(product.description).toBe(FORMY_DESCRIPTION_HE)
    expect(product.provider).toEqual({ '@id': `${ORIGIN}/#organization` })
    expect(nodeById(`${ORIGIN}/#website`).about).toEqual({ '@id': `${ORIGIN}/#software-application` })
    // The Organization stays the first node: tests and callers read it as [0].
    expect(graph['@graph'][0]['@type']).toBe('Organization')
    expect(findDanglingIdReferences(graph)).toEqual([])
  })

  it('leaves the product off a customer\'s public form, and nothing dangles there', () => {
    const formGraph = buildGlobalJsonLdGraph({ origin: ORIGIN, employees: [], founders: [], includeSoftwareApplication: false })!
    expect(formGraph['@graph'].map((node: any) => node['@type'])).toEqual(['Organization', 'WebSite'])
    expect(formGraph['@graph'][1]).not.toHaveProperty('about')
    expect(findDanglingIdReferences(formGraph)).toEqual([])
    expect(read('app.vue')).toContain('includeSoftwareApplication: !isPublicFormPage.value')
  })

  it('gives references that resolve to those nodes, and a minimal inline node without an origin', () => {
    expect(formySoftwareApplicationRef(`${ORIGIN}/`)).toEqual({ '@id': formySoftwareApplicationId(ORIGIN) })
    expect(formySoftwareApplicationRef('')).toBeUndefined()
    expect(formyOrganizationRef(ORIGIN)).toEqual({ '@id': `${ORIGIN}/#organization` })
    expect(formyOrganizationRef('')).toEqual({ '@type': 'Organization', name: 'Formy' })
    const ids = new Set(graph['@graph'].map((node: any) => node['@id']))
    expect(ids.has(formySoftwareApplicationRef(ORIGIN)!['@id'])).toBe(true)
    expect(ids.has(formyOrganizationRef(ORIGIN)['@id'])).toBe(true)
  })
})

describe('page-level nodes point at the one product and the one Organization', () => {
  const featurePages = readdirSync(resolve(clientRoot, 'pages/features'))
    .filter((file) => file.endsWith('.vue'))
    .map((file) => `pages/features/${file}`)

  it('every feature page SoftwareApplication is part of the product', () => {
    // The node's own `@id` line ends with a comma; a `mainEntity` reference to it does not.
    const declaration = "'@id': `${canonicalUrl.value}#software`,"
    const declaring = featurePages.filter((page) => read(page).includes(declaration))
    expect(declaring.length).toBeGreaterThan(20)
    for (const page of declaring) {
      const source = read(page)
      const start = source.indexOf(declaration)
      const end = source.indexOf('})),', start)
      expect(source.slice(start, end), page)
        .toContain("isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#software-application` } : undefined,")
    }
  })

  it('the government forms hub uses the product node instead of a Formy of its own', () => {
    const source = read('pages/templates/israeli-government-forms.vue')
    expect(source).toContain('...buildFormySoftwareApplicationCore({ origin: seoOrigin.value, appName: appName.value })')
    expect(source).not.toMatch(/#software`,\n/)
  })

  it('template pages reference the Organization instead of declaring an inline "Formy"', () => {
    const source = read('pages/templates/[slug].vue')
    expect(source).not.toMatch(/'@type': 'Organization',\s*name: 'Formy'/)
    expect(source).not.toContain("logo-square-color.png'")
    expect(source.match(/formyOrganizationRef\(seoOrigin\.value\)/g)?.length).toBeGreaterThanOrEqual(20)
  })

  it('a blog post declares the blog it is part of, with the @id /blog gives it', () => {
    const post = read('pages/blog/[slug].vue')
    const index = read('pages/blog/index.vue')
    expect(index).toContain("'@id': `${canonicalUrl.value}#blog`")
    expect(index).toContain("const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/blog` : '/blog'))")
    expect(post).toMatch(/'@type': 'Blog',\s*'@id': `\$\{seoOrigin\.value\}\/blog#blog`,/)
    // /blog lists each post under the @id the post's own page gives it.
    expect(post).toContain("'@id': `${canonicalUrl.value}#article`")
    expect(post).toContain("const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/blog/${post.slug}` : `/blog/${post.slug}`))")
    expect(index).toContain("'@id': `${seoOrigin.value}/blog/${post.slug}#article`")
  })
})
