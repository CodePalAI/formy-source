import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as Vue from 'vue'
import { parse } from '@vue/compiler-sfc'

import integrationMetaHe from '../../data/integrations/meta.he.js'
import { getIntegrationFaqs } from '../../data/seo/integration-faqs.js'
import { OG_CARD_HEIGHT, OG_CARD_WIDTH, ogCardPath } from '../../data/seo/og-cards.js'
import { splitHebrewPrefixedLatin, stripBidiMarks } from '../../lib/bidi.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { INTEGRATION_CATALOG, normalizeIntegrationSlug } from '../../lib/integrations/catalog.js'
import { sitemapEntryDay } from '../../lib/seo/page-dates.js'
import { integrationsDirectoryLinks, resolveIntegrationsDirectory } from '../../lib/integrations/directory.js'
import { MONDAY_GUIDE_SLUG } from '../../lib/integrations/monday.js'
import {
  INTEGRATION_GUIDE_SOURCES,
  PUBLISHED_INTEGRATION_SITEMAP_ENTRIES,
  PUBLISHED_INTEGRATION_SLUGS,
} from '../../lib/seo/indexability-contract.js'

/**
 * Every /integrations guide is bundled with the app. The section used to read
 * a Notion database that belongs to the upstream product, so its cards, its
 * sitemap entries and part of its copy came from a third party at request
 * time. These tests keep the lists that define the section in step and
 * evaluate the real page scripts, so a guide cannot 404 by accident and the
 * section cannot quietly start fetching again.
 */

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (relativePath: string) => readFileSync(join(root, relativePath), 'utf8')
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor

const catalogSlugs = INTEGRATION_CATALOG.map((entry) => entry.slug)

function articleBodies() {
  const source = read('pages/integrations/[slug].vue')
  const start = source.indexOf('const integrationBodies = {')
  const block = source.slice(start, source.indexOf('\n}', start))
  const files = Object.fromEntries(
    [...source.matchAll(/^import (\w+IntegrationBody) from '~\/(components\/pages\/integrations\/\w+\.vue)'$/gm)]
      .map(([, name, path]) => [name, `client/${path}`]),
  )

  return Object.fromEntries(
    [...block.matchAll(/^\s+'([^']+)': (\w+IntegrationBody),$/gm)].map(([, slug, name]) => [slug, files[name]]),
  )
}
const articleBodySlugs = () => Object.keys(articleBodies())

type PageOptions = { metaHe?: Record<string, Record<string, any>> }

async function evaluatePage(
  file: '[slug]',
  slug = '',
  { metaHe = integrationMetaHe }: PageOptions = {},
) {
  const sfc = parse(read(`pages/integrations/${file}.vue`)).descriptor
  const setup = sfc.scriptSetup!.content
  const metadata: Record<string, unknown>[] = []
  const heads: Record<string, unknown>[] = []
  const statuses: number[] = []
  const components = Object.fromEntries(
    [...setup.matchAll(/^import (\w+) from '[^']+\.vue'$/gm)].map(([, name]) => [
      name,
      { name, render: () => Vue.h('div') },
    ]),
  )

  const dependencies = {
    ...components,
    computed: Vue.computed,
    ref: Vue.ref,
    integrationMetaHe: metaHe,
    getIntegrationFaqs,
    TOMER_GAL,
    authorPersonJsonLd,
    usePublicAssetUrl: () => (path: string) => path,
    normalizeIntegrationSlug,
    sitemapEntryDay,
    ogCardPath,
    splitHebrewPrefixedLatin,
    stripBidiMarks,
    OG_CARD_WIDTH,
    OG_CARD_HEIGHT,
    useRoute: () => ({ params: { slug } }),
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
    useAppDirection: () => ({ direction: Vue.ref('rtl'), isRtl: Vue.ref(true) }),
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useOpnSeoMeta: (value: Record<string, unknown>) => metadata.push(value),
    useHead: (value: Record<string, unknown>) => heads.push(value),
    useRequestEvent: () => ({}),
    setResponseStatus: (_event: unknown, status: number) => statuses.push(status),
  }

  const body = setup
    .replace(/^import .+ from ['"].+['"]\s*$/gm, '')
    .replace(/import\.meta\.server/g, 'true')
  const bindings = 'integrationH1, integrationH1Parts, integrationDescription, integrationSeoTitle, canonicalUrl, responseStatus, bodyComponent'

  const page = await new AsyncFunction('dependencies', `
    const { ${Object.keys(dependencies).join(', ')} } = dependencies
    ${body}
    return { ${bindings} }
  `)(dependencies)

  return { page, metadata, heads, statuses }
}

const resolveText = (value: unknown) => (typeof value === 'function' ? value() : Vue.unref(value))
const jsonLdOf = (heads: Record<string, unknown>[]) =>
  heads.flatMap((head) => {
    const scripts = Vue.unref(head.script as unknown) as { innerHTML: string }[] | undefined
    return (scripts || []).map((script) => JSON.parse(Vue.unref(script.innerHTML)))
  })

describe('the bundled integration catalogue', () => {
  it('lists the same guides everywhere the section is defined', () => {
    const expected = [...catalogSlugs].sort()
    const listed = Object.keys(integrationMetaHe).filter((slug) => !integrationMetaHe[slug].unlisted)

    expect(new Set(catalogSlugs).size).toBe(catalogSlugs.length)
    expect([...PUBLISHED_INTEGRATION_SLUGS].sort()).toEqual(expected)
    expect(listed.sort()).toEqual(expected)
    // An unlisted guide has its metadata and its body, and nothing lists it.
    expect(articleBodySlugs().sort()).toEqual(Object.keys(integrationMetaHe).sort())
  })

  // The sitemap dates each guide by its own files (scripts/generate-sitemap-
  // lastmod.mjs), so the list has to name the body the page really renders.
  it('names each published guide\'s own source files, its rendered body first', () => {
    const bodies = articleBodies()
    expect(Object.keys(INTEGRATION_GUIDE_SOURCES).sort()).toEqual([...PUBLISHED_INTEGRATION_SLUGS].sort())
    for (const [slug, files] of Object.entries(INTEGRATION_GUIDE_SOURCES)) {
      expect(files[0], slug).toBe(bodies[slug])
      for (const file of files) expect(existsSync(join(root, '..', file)), file).toBe(true)
      expect(files, slug).not.toContain('client/pages/integrations/[slug].vue')
    }
  })

  it.each([
    ['how-to-connect-your-form-with-make', 'how-to-connect-your-form-with-make'],
    ['/How-To-Connect-Your-Form-With-Make/', 'how-to-connect-your-form-with-make'],
    [['how-to-connect-your-form-with-make', 'extra'], 'how-to-connect-your-form-with-make'],
    ['  ', ''],
    [undefined, ''],
    [null, ''],
  ])('normalizes the route param %j to %j', (value, expected) => {
    expect(normalizeIntegrationSlug(value)).toBe(expected)
  })
})

describe('/integrations/[slug]', () => {
  it.each(catalogSlugs)('serves %s from the bundle with its own heading and SEO copy', async (slug) => {
    const { page, metadata, statuses } = await evaluatePage('[slug]', slug)
    const meta = integrationMetaHe[slug]

    expect(Vue.unref(page.responseStatus)).toBe(200)
    expect(statuses).toEqual([])
    expect(Vue.unref(page.bodyComponent)).toBeTruthy()
    expect(Vue.unref(page.integrationH1)).toBe(meta.h1)
    expect(resolveText(metadata[0].title)).toBe(meta.meta_title)
    expect(resolveText(metadata[0].description)).toBe(meta.description)
    expect(resolveText(metadata[0].robots)).toBeNull()
    expect(resolveText(metadata[0].canonical)).toBe(`https://formy.test/integrations/${slug}`)
    expect(meta.meta_title.length).toBeLessThanOrEqual(55)
    expect(meta.description.length).toBeLessThanOrEqual(155)
  })

  it('normalizes the route param before looking the guide up', async () => {
    const slug = catalogSlugs[0]
    const { page } = await evaluatePage('[slug]', `/${slug.toUpperCase()}/`)

    expect(Vue.unref(page.responseStatus)).toBe(200)
    expect(Vue.unref(page.canonicalUrl)).toBe(`https://formy.test/integrations/${slug}`)
  })

  // The first slug is an article the upstream catalogue published and Formy
  // never did.
  it.each([
    'how-to-connect-n8n-to-your-opnform',
    'not-a-guide',
  ])('answers 404 with noindex for %s', async (slug) => {
    const { page, metadata, statuses } = await evaluatePage('[slug]', slug)

    expect(Vue.unref(page.responseStatus)).toBe(404)
    expect(statuses).toEqual([404])
    expect(Vue.unref(page.bodyComponent)).toBeNull()
    expect(resolveText(metadata[0].robots)).toBe('noindex, nofollow')
  })
})

describe('/integrations', () => {
  // The hub is the directory of every way a form connects
  // (test/unit/integrations-directory.test.ts); here, only that it links every
  // guide this section publishes.
  it('links every published guide from the directory', () => {
    const links = new Set(integrationsDirectoryLinks())
    for (const slug of catalogSlugs) expect(links.has(`/integrations/${slug}`), slug).toBe(true)
  })
})

describe('the section reaches no third party', () => {
  it.each([
    'pages/integrations/index.vue',
    'pages/integrations/[slug].vue',
    'sitemap.js',
    'lib/integrations/catalog.js',
  ])('%s has no CMS store and no network call', (file) => {
    expect(read(file)).not.toMatch(/useNotionCmsStore|\bfetch\(|useAsyncData|useFetch\(|notion-forms-worker|opnformConfig/)
  })

  // /sitemap loads the bundled template card index through useAsyncData; the
  // guides it lists need nothing loaded at all.
  it('pages/sitemap.vue lists the guides without loading them', () => {
    const source = read('pages/sitemap.vue')

    expect(source).not.toMatch(/useNotionCmsStore|\bfetch\(|useFetch\(|notion-forms-worker|opnformConfig/)
    expect(source).not.toMatch(/useAsyncData\(\s*['"]html-sitemap-integrations/)
    expect(source).toMatch(/const integrationsList = PUBLISHED_INTEGRATION_SLUGS\b/)
    expect(source).toMatch(/entries: integrationsList \}/)
  })

  it('carries no Notion worker in the client config', () => {
    expect(read('opnform.config.js')).not.toMatch(/notion/i)
  })

  // The guides used to open with screenshots of the upstream product, hotlinked
  // from its Notion workspace. An article image has to be a file this app ships.
  it.each(
    readdirSync(join(root, 'components/pages/integrations')).filter((file) => file.endsWith('.vue')),
  )('components/pages/integrations/%s loads no image from another host', (file) => {
    const source = read(`components/pages/integrations/${file}`)
    const sources = [...source.matchAll(/<img\b[^>]*?\ssrc="([^"]+)"/g)].map(([, src]) => src)

    expect(sources.filter((src) => !src.startsWith('/'))).toEqual([])
    expect(source).not.toMatch(/notion\.so|notion\.site/)
  })
})

/**
 * The monday.com guide is written here too, and listed like the others: a
 * card, a sitemap entry and an indexable article. Its metadata carries extras
 * the other guides do not (a share card, TechArticle about/mentions), and the
 * `unlisted` flag can still pull it back to a reviewable noindex page.
 */
describe('the monday.com guide', () => {
  const meta = integrationMetaHe[MONDAY_GUIDE_SLUG]
  const MAKE_SLUG = 'how-to-connect-your-form-with-make'

  it('is listed in the catalogue, the published set and the sitemap', () => {
    expect(meta.unlisted).toBeFalsy()
    expect(catalogSlugs).toContain(MONDAY_GUIDE_SLUG)
    expect(PUBLISHED_INTEGRATION_SLUGS).toContain(MONDAY_GUIDE_SLUG)
    expect(PUBLISHED_INTEGRATION_SITEMAP_ENTRIES.map((entry) => entry.url))
      .toContain(`/integrations/${MONDAY_GUIDE_SLUG}`)
  })

  it('serves a 200 that search engines may index', async () => {
    const { page, metadata, statuses } = await evaluatePage('[slug]', MONDAY_GUIDE_SLUG)

    expect(Vue.unref(page.responseStatus)).toBe(200)
    expect(statuses).toEqual([])
    expect(Vue.unref(page.bodyComponent)).toBeTruthy()
    expect(resolveText(metadata[0].robots)).toBeNull()
  })

  it('takes its title, description, canonical and share card from its metadata', async () => {
    const { page, metadata } = await evaluatePage('[slug]', MONDAY_GUIDE_SLUG)
    const seo = metadata[0]

    expect(resolveText(seo.ogImage)).toBe(ogCardPath(meta.og_card))
    expect(resolveText(seo.ogImage)).toMatch(/^\/img\/og\/monday-integration\.[a-f0-9]{64}\.jpg$/)
    expect([resolveText(seo.ogImageWidth), resolveText(seo.ogImageHeight)]).toEqual([1200, 630])
    expect(resolveText(seo.ogImageAlt)).toBe(meta.h1)

    expect(meta.meta_title.length).toBeLessThanOrEqual(55)
    expect(meta.description.length).toBeLessThanOrEqual(155)
    expect(Vue.unref(page.integrationH1)).toBe(meta.h1)
    expect(resolveText(seo.title)).toBe(meta.meta_title)
    expect(resolveText(seo.description)).toBe(meta.description)
    expect(Vue.unref(page.canonicalUrl)).toBe(`https://formy.test/integrations/${MONDAY_GUIDE_SLUG}`)
    for (const phrase of ['monday', 'Make', 'PDF']) expect(meta.meta_title).toContain(phrase)
  })

  it('keeps the Hebrew prefix on the line of the brand it is attached to', async () => {
    const monday = await evaluatePage('[slug]', MONDAY_GUIDE_SLUG)
    const parts = Vue.unref(monday.page.integrationH1Parts) as { text: string, keep: boolean }[]

    expect(parts.map((part) => part.text).join('')).toBe(meta.h1)
    expect(parts.filter((part) => part.keep).map((part) => part.text)).toEqual(['ל-monday.com:'])
    // The phrase after the colon is joined by no-break spaces, so the heading
    // can only break at the colon.
    expect(meta.h1.split(': ')[1]).toBe('פריט\u00A0חדש\u00A0לכל\u00A0תגובה')

    const make = await evaluatePage('[slug]', MAKE_SLUG)
    expect(Vue.unref(make.page.integrationH1Parts)).toEqual([{ text: integrationMetaHe[MAKE_SLUG].h1, keep: false }])
  })

  it('ties the article to monday.com and Make, with its FAQ, in structured data', async () => {
    const { heads } = await evaluatePage('[slug]', MONDAY_GUIDE_SLUG)
    const schemas = jsonLdOf(heads)
    const article = schemas.find((schema) => schema['@type'] === 'TechArticle')
    const faq = schemas.find((schema) => schema['@type'] === 'FAQPage')

    expect(article).toMatchObject({
      headline: meta.h1,
      inLanguage: 'he-IL',
      datePublished: meta.schema.datePublished,
      dateModified: meta.schema.dateModified,
    })
    expect(article.about).toEqual([expect.objectContaining({ name: 'monday.com', url: 'https://monday.com' })])
    expect(article.mentions).toEqual([expect.objectContaining({ name: 'Make', url: 'https://www.make.com' })])
    expect(JSON.stringify(article)).not.toMatch(/SoftwareApplication|Make_\(software\)/)
    expect(faq.mainEntity).toHaveLength(getIntegrationFaqs(MONDAY_GUIDE_SLUG).length)
  })

  it('leaves the other guides\' structured data and share image as they were', async () => {
    const { heads, metadata } = await evaluatePage('[slug]', MAKE_SLUG)
    const article = jsonLdOf(heads).find((schema) => schema['@type'] === 'TechArticle')

    expect(resolveText(metadata[0].ogImage)).toBeNull()
    for (const key of ['datePublished', 'about', 'mentions']) {
      expect(article, key).not.toHaveProperty(key)
    }
    // Without a declared date, a guide is dated like its sitemap entry.
    expect(article.dateModified).toBe(sitemapEntryDay(`/integrations/${MAKE_SLUG}`))
    expect(article.dateModified).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('has a directory card that links it, with a generic icon and no brand logo', () => {
    const card = resolveIntegrationsDirectory().entries.find((entry) => entry.id === 'monday')!

    expect(card.guide?.path).toBe(`/integrations/${MONDAY_GUIDE_SLUG}`)
    expect(card.icon).toBe('i-heroicons:view-columns')
    expect(card.icon).not.toMatch(/monday/i)
  })

  it('can still be pulled back with `unlisted`: noindex, follow and no card, catalogue entry or not', async () => {
    const pulledBack = { ...integrationMetaHe, [MONDAY_GUIDE_SLUG]: { ...meta, unlisted: true } }

    const article = await evaluatePage('[slug]', MONDAY_GUIDE_SLUG, { metaHe: pulledBack })
    expect(Vue.unref(article.page.responseStatus)).toBe(200)
    expect(resolveText(article.metadata[0].robots)).toBe('noindex, follow')

    const card = resolveIntegrationsDirectory({ metaBySlug: pulledBack }).entries.find((entry) => entry.id === 'monday')!
    expect(catalogSlugs).toContain(MONDAY_GUIDE_SLUG)
    expect(card.guide).toBeNull()
    // The monday feature page merged into this guide on 26 Nov 2026, so no buyer page remains.
    expect(card.buyer ?? null).toBeNull()
  })
})
