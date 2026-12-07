import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'

import integrationMetaHe from '../../data/integrations/meta.he.js'
import { TOMER_GAL, authorPersonJsonLd, getAuthor } from '../../data/authors.js'
import {
  HELP_CENTER_PATH,
  HELP_CENTER_PUBLISHED_AT,
  HELP_CENTER_VERIFIED_AT,
  getHelpArticle,
  helpArticlePath,
  helpArticles,
} from '../../data/help/catalog.js'
import { HELP_CATEGORIES, helpCategory } from '../../data/help/categories.js'
import { helpLabel } from '../../data/help/ui-labels.js'
import { HELP_SCREENSHOTS, helpScreenshot } from '../../data/help/screenshots.js'
import { howToVideoCatalog } from '../../data/seo/how-to-videos.catalog.js'
import { helpArticleScreenshots } from '../../lib/help/article-figures.js'
import { parseHelpRichText } from '../../lib/help/rich-text.js'
import { searchHelpEntries } from '../../lib/help/search.js'
import { PUBLISHED_INTEGRATION_SLUGS } from '../../lib/seo/indexability-contract.js'
import { hebrewDateLabel } from '../../lib/seo/content-provenance-note.js'
import { formyOrganizationRef } from '../../lib/seo/global-jsonld.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { importDuringHydration } from '../../lib/browser/hydration-import.js'
import { fieldDir } from '../../lib/bidi.js'
import { articleCaptureSizes } from '../../lib/seo/capture-variants.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

// The help center's pages as the server renders them, without a Nuxt build:
// each SFC's template is compiled and its <script setup> runs with the
// page's real data modules and stand-ins for the Nuxt composables, the way the
// capability-page tests render their pages.

const clientRoot = resolve(__dirname, '../..')
const source = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor

type Dependencies = Record<string, unknown>

function sfc(path: string) {
  const { descriptor } = parse(source(path))
  const render = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
  const body = descriptor.scriptSetup!.content
    .replace(/^import\s[\s\S]*?\sfrom\s+'[^']+'\s*$/gm, '')
    .replace(/import\.meta\.glob\([^)]*\)/, 'helpBodies')
  expect(body, path).not.toMatch(/^import\s/m)
  return { render, body }
}

function component(path: string, { props = [] as string[], bindings, dependencies, components = {} }: { props?: string[], bindings: string[], dependencies: Dependencies, components?: Record<string, unknown> }) {
  const { render, body } = sfc(path)
  return Vue.defineComponent({
    props,
    components,
    setup(setupProps) {
      const run = new AsyncFunction('dependencies', `
        const { ${[...Object.keys(dependencies), 'defineProps'].join(', ')} } = dependencies
        ${body}
        return { ${bindings.join(', ')} }
      `)
      return run({ ...dependencies, defineProps: () => setupProps })
    },
    render,
  })
}

const NuxtLink = Vue.defineComponent({
  props: ['to'],
  setup: (props, { slots }) => () => Vue.h('a', { href: typeof props.to === 'string' ? props.to : `#route-${props.to?.name}` }, slots.default?.()),
})
// Nuxt Icon's <UIcon> in CSS mode: a span with the icon's class.
const UIcon = Vue.defineComponent({
  props: ['name'],
  setup: props => () => Vue.h('span', { class: ['iconify', props.name] }),
})
const ContentProvenanceNote = Vue.defineComponent({
  props: ['lastVerified', 'author', 'byline'],
  setup: (props) => () => Vue.h('p', { 'data-testid': 'content-provenance-note', 'data-verified': props.lastVerified, 'data-byline': String(Boolean(props.byline)) }),
})

const HelpRichText = component('components/pages/help/HelpRichText.vue', {
  props: ['text', 'tag'],
  bindings: ['parts'],
  dependencies: { computed: Vue.computed, parseHelpRichText, helpLabel },
  components: { NuxtLink },
})
const HelpTable = component('components/pages/help/HelpTable.vue', {
  props: ['table'],
  bindings: [],
  dependencies: {},
  components: { HelpRichText },
})
const HelpFigure = component('components/pages/help/HelpFigure.vue', {
  props: ['name'],
  bindings: ['WIDTH_CLASS', 'publicAssetUrl', 'shot', 'articleCaptureSizes'],
  dependencies: { computed: Vue.computed, helpScreenshot, usePublicAssetUrl: () => (path: string) => path, articleCaptureSizes },
  components: { CaptureSources },
})
const HelpEntryCard = component('components/pages/help/HelpEntryCard.vue', {
  props: ['entry', 'compact', 'showCategory'],
  bindings: [],
  dependencies: {},
  components: { NuxtLink },
})

const nuxtStandIns = (slug: string | null, captured: { meta?: Record<string, unknown> }) => ({
  computed: Vue.computed,
  ref: Vue.ref,
  shallowRef: Vue.shallowRef,
  definePageMeta: () => {},
  defineRouteRules: () => {},
  useRoute: () => ({ params: { slug } }),
  useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
  usePublicAssetUrl: () => (path: string) => path,
  useCurrentActor: () => ({ isAuthenticated: Vue.ref(false), isLocalActorMode: Vue.ref(false) }),
  useMarketingCtaAuth,
  useFeatureFlag: (key: string) => key === 'allow_public_registration',
  useOpnSeoMeta: (meta: Record<string, unknown>) => { captured.meta = meta },
  useNuxtApp: () => ({ isHydrating: false }),
  importDuringHydration,
  createError: (error: { statusCode: number }) => Object.assign(new Error(`HTTP ${error.statusCode}`), error),
})

const helpBodies = Object.fromEntries(helpArticles.map((article) => [
  `../../data/help/articles/${article.slug}.js`,
  () => import(`../../data/help/articles/${article.slug}.js`).then((module) => module.default),
]))

async function renderArticle(slug: string) {
  const captured: { meta?: Record<string, unknown> } = {}
  const page = component('pages/help/[slug].vue', {
    bindings: ['HELP_CENTER_PATH', 'article', 'category', 'body', 'author', 'publicAssetUrl', 'publishedLabel', 'updatedLabel', 'verifiedLabel', 'video', 'shouldGoDashboard', 'cta'],
    dependencies: {
      ...nuxtStandIns(slug, captured),
      helpBodies,
      HELP_CENTER_PATH,
      getHelpArticle,
      helpArticlePath,
      helpCategory,
      howToVideoCatalog,
      authorPersonJsonLd,
      getAuthor,
      formyOrganizationRef,
      hebrewDateLabel,
      helpArticleScreenshots,
    },
    components: { NuxtLink, HelpRichText, HelpTable, HelpFigure, ContentProvenanceNote },
  })
  const app = Vue.createSSRApp(page)
  const warnings: string[] = []
  const errors: unknown[] = []
  app.config.warnHandler = (message) => warnings.push(message)
  app.config.errorHandler = (error) => { errors.push(error) }
  const html = await renderToString(app)
  if (errors.length) throw errors[0]
  expect(warnings, slug).toEqual([])
  return { html, meta: captured.meta! }
}

async function renderHub() {
  const captured: { meta?: Record<string, unknown> } = {}
  const page = component('pages/help/index.vue', {
    bindings: ['verifiedAt', 'verifiedLabel', 'query', 'entries', 'searching', 'results', 'groups', 'author', 'publicAssetUrl', 'cta', 'fieldDir'],
    dependencies: {
      ...nuxtStandIns(null, captured),
      HELP_CENTER_PATH,
      HELP_CENTER_PUBLISHED_AT,
      HELP_CENTER_VERIFIED_AT,
      helpArticlePath,
      helpArticles,
      HELP_CATEGORIES,
      integrationMetaHe,
      PUBLISHED_INTEGRATION_SLUGS,
      searchHelpEntries,
      TOMER_GAL,
      authorPersonJsonLd,
      hebrewDateLabel,
      fieldDir,
    },
    components: { NuxtLink, HelpEntryCard, ContentProvenanceNote, UIcon },
  })
  const app = Vue.createSSRApp(page)
  const warnings: string[] = []
  app.config.warnHandler = (message) => warnings.push(message)
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return { html, meta: captured.meta! }
}

const count = (html: string, pattern: RegExp) => (html.match(pattern) || []).length
// As Vue's server renderer escapes text and attribute values.
const escapeHtml = (value: string) => value
  .replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '&#39;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const visibleText = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')

describe('help article pages', () => {
  it.each(helpArticles.map((article) => [article.slug]))('renders %s with every section, one h1 and no stray markup', async (slug) => {
    const article = getHelpArticle(slug)!
    const body = (await import(`../../data/help/articles/${slug}.js`)).default
    const { html, meta } = await renderArticle(slug)

    expect(count(html, /<h1\b/g)).toBe(1)
    expect(html).toContain(article.title)
    for (const heading of ['מה צריך לפני שמתחילים', 'איך עושים את זה, שלב אחר שלב', 'איך בודקים שזה עבד', 'מה עושים כשמשהו לא עובד', 'מגבלות ומסלולים', 'מה אי אפשר לעשות', 'מה עוד כדאי לקרוא']) {
      expect(html, `${slug}: ${heading}`).toContain(heading)
    }
    expect(count(html, /<li id="step-\d+"/g)).toBe(body.steps.length)
    expect(count(html, /<dt\b/g)).toBe(body.problems.length)
    expect(html).toContain('<table')
    expect(html).toContain(`href="${article.feature.to}"`)
    for (const link of body.related) expect(html, link.to).toContain(`href="${link.to}"`)
    expect(html).toContain(`<time datetime="${article.publishedAt}">`)
    // His byline only where he OKed the article under his name; the others
    // carry the impersonal note and name the Organization.
    const bylined = article.byline !== false
    expect(html.includes('data-testid="help-byline"'), slug).toBe(bylined)
    expect(html.includes('href="/authors/tomer-gal"'), slug).toBe(bylined)
    // R ("he is responsible") beside his byline, I ("written with AI help") without it.
    expect(html, slug).toContain(`data-byline="${bylined}"`)
    expect(html).toContain(`data-verified="${article.provenance.lastVerified}"`)
    expect(html).toContain(`#route-register`)

    const text = visibleText(html)
    expect(text, slug).not.toMatch(/\[\[|\]\]|\]\(/)
    for (const label of body.steps.flatMap((step: { text: string }) => parseHelpRichText(step.text)).filter((part: { type: string }) => part.type === 'label')) {
      expect(text, `${slug}: ${label.key}`).toContain(helpLabel(label.key)!)
    }

    expect(meta.title).toBe(article.metaTitle)
    expect(meta.description).toBe(article.metaDescription)
    expect(Vue.unref(meta.canonical)).toBe(`https://formy.test/help/${slug}`)
    expect(meta.breadcrumbs).toEqual([
      { name: 'בית', url: '/' },
      { name: 'מרכז העזרה', url: '/help' },
      { name: article.title, url: `/help/${slug}` },
    ])
    const [schema] = Vue.unref(meta.extraJsonLd) as Array<Record<string, any>>
    expect(schema['@type']).toBe('TechArticle')
    expect(schema.headline).toBe(article.title)
    expect(schema.datePublished).toBe(article.publishedAt)
    expect(schema.dateModified).toBe(article.updatedAt)
    expect(schema.articleSection).toBe(helpCategory(article.category)!.title)
    if (bylined) expect(schema.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', url: 'https://formy.test/authors/tomer-gal' })
    else expect(schema.author).toEqual({ '@id': 'https://formy.test/#organization' })
    expect(schema.publisher).toEqual({ '@id': 'https://formy.test/#organization' })
    expect(schema.isPartOf.url).toBe('https://formy.test/help')

    // Each screenshot sits with the step, check or section it shows; the
    // first one in reading order is the article's image.
    const figures = [
      ...body.steps.map((step: { figure?: string }) => step.figure),
      ...(body.checkFigures || []),
      ...(body.sections || []).map((section: { figure?: string }) => section.figure),
    ].filter(Boolean) as string[]
    expect(count(html, /data-testid="help-figure"/g), slug).toBe(figures.length)
    for (const key of figures) {
      const shot = HELP_SCREENSHOTS[key as keyof typeof HELP_SCREENSHOTS]
      expect(html, `${slug}: ${key}`).toContain(captureSourcesHtml(shot, articleCaptureSizes(shot.display)))
      expect(html, `${slug}: ${key}`).toContain(`src="${shot.jpg}" alt="${escapeHtml(shot.alt)}" width="${shot.width}" height="${shot.height}" loading="lazy" decoding="async"`)
      expect(html, `${slug}: ${key}`).toContain(`href="${shot.jpg}" target="_blank" rel="noopener"`)
      expect(html, `${slug}: ${key}`).toContain(escapeHtml(shot.caption))
    }
    if (figures.length) {
      const lead = HELP_SCREENSHOTS[figures[0] as keyof typeof HELP_SCREENSHOTS]
      expect(schema.image, slug).toEqual({
        '@type': 'ImageObject',
        url: `https://formy.test${lead.jpg}`,
        width: lead.width,
        height: lead.height,
        caption: lead.caption,
      })
    } else {
      expect(schema, slug).not.toHaveProperty('image')
    }
  })

  it('links the how-to video only where one exists', async () => {
    const { html } = await renderArticle('signing-round-signer-order')
    expect(html).toContain('href="/videos/signing-round-rental-agreement"')
    const { html: withoutVideo } = await renderArticle('check-signed-document')
    expect(withoutVideo).not.toContain('href="/videos/')
  })

  it('answers an unknown slug with a 404', async () => {
    await expect(renderArticle('no-such-article')).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('help hub page', () => {
  it('lists every article under its section and the published setup guides, with one h1', async () => {
    const { html, meta } = await renderHub()
    expect(count(html, /<h1\b/g)).toBe(1)
    for (const article of helpArticles) expect(html, article.slug).toContain(`href="/help/${article.slug}"`)
    for (const category of HELP_CATEGORIES) expect(html, category.id).toContain(`id="${category.id}"`)
    for (const slug of HELP_CATEGORIES.flatMap((category) => category.guides || [])) {
      expect(html, slug).toContain(`href="/integrations/${slug}"`)
    }
    expect(html).toContain('role="search"')
    expect(html).toContain(`<time datetime="${HELP_CENTER_VERIFIED_AT}">`)
    expect(html).toContain('#route-register')

    const [collection] = Vue.unref(meta.extraJsonLd) as Array<Record<string, any>>
    expect(collection['@type']).toBe('CollectionPage')
    expect(collection.mainEntity.itemListElement.map((item: { url: string }) => item.url))
      .toEqual(HELP_CATEGORIES.flatMap((category) => helpArticles.filter((article) => article.category === category.id)).map((article) => `https://formy.test/help/${article.slug}`))
    expect(meta.breadcrumbs).toEqual([{ name: 'בית', url: '/' }, { name: 'מרכז העזרה', url: '/help' }])
  })
})
