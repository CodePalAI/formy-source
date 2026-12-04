import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'

import { TOMER_GAL, authorPersonJsonLd, getAuthor } from '../../data/authors.js'
import {
  GUIDES_HUB_NAME,
  GUIDES_PATH,
  GUIDES_PUBLISHED_AT,
  GUIDES_SCREENSHOT_NOTE,
  GUIDES_VERIFIED_AT,
  getGuide,
  guidePath,
  guideRef,
  guides,
} from '../../data/guides/catalog.js'
import { guideFigure } from '../../data/guides/figures.js'
import { guideLabel } from '../../data/guides/ui-labels.js'
import { getHelpArticle } from '../../data/help/catalog.js'
import { helpRichTextPlain, parseHelpRichText } from '../../lib/help/rich-text.js'
import { hebrewDateLabel } from '../../lib/seo/content-provenance-note.js'
import { articleCaptureSizes } from '../../lib/seo/capture-variants.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'
import {
  DESKTOP_TITLE_BUDGET,
  auditDescription,
  auditMobileDescription,
  auditTitle,
  renderTitleWithBrand,
} from '../../lib/seo/serp-appearance.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { importDuringHydration } from '../../lib/browser/hydration-import.js'

// The workflow guides as the server renders them, without a Nuxt build: each
// SFC's template is compiled and its <script setup> runs with the real data
// modules and stand-ins for the Nuxt composables, as the help center's pages
// are rendered in help-pages-render.test.ts.

const clientRoot = resolve(__dirname, '../..')
const source = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor

type Dependencies = Record<string, unknown>

function sfc(path: string) {
  const { descriptor } = parse(source(path))
  const render = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
  const body = descriptor.scriptSetup!.content
    .replace(/^import\s[\s\S]*?\sfrom\s+'[^']+'\s*$/gm, '')
    .replace(/import\.meta\.glob\([^)]*\)/, 'guideBodies')
  expect(body, path).not.toMatch(/^import\s/m)
  return { render, body }
}

function component(path: string, { props = [] as string[] | Record<string, unknown>, bindings, dependencies, components = {} }: { props?: string[] | Record<string, unknown>, bindings: string[], dependencies: Dependencies, components?: Record<string, unknown> }) {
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
  setup: (props, { slots }) => () => Vue.h('a', { href: typeof props.to === 'string' ? props.to : `#route-${props.to?.name}?${new URLSearchParams(props.to?.query || {}).toString()}` }, slots.default?.()),
})
const ContentProvenanceNote = Vue.defineComponent({
  props: ['lastVerified', 'author', 'extra'],
  setup: (props) => () => Vue.h('p', { 'data-testid': 'content-provenance-note', 'data-verified': props.lastVerified, 'data-extra': props.extra }),
})

const GuideRichText = component('components/pages/guides/GuideRichText.vue', {
  props: ['text', 'tag'],
  bindings: ['parts'],
  dependencies: { computed: Vue.computed, parseHelpRichText, guideLabel },
  components: { NuxtLink },
})
const GuideTable = component('components/pages/guides/GuideTable.vue', {
  props: ['table'],
  bindings: [],
  dependencies: {},
  components: { GuideRichText },
})
const GuideFigure = component('components/pages/guides/GuideFigure.vue', {
  // As the SFC declares them: `eager` is a Boolean prop, so a bare attribute is true.
  props: { name: { type: String, required: true }, eager: { type: Boolean, default: false } },
  bindings: ['WIDTH_CLASS', 'publicAssetUrl', 'shot', 'articleCaptureSizes'],
  dependencies: { computed: Vue.computed, guideFigure, usePublicAssetUrl: () => (path: string) => path, articleCaptureSizes },
  components: { CaptureSources },
})
// The signing report link renders nothing until a report is published
// (data/reports/index.js); data-report-mention.spec.ts checks it.
const SigningReportMention = { name: 'SigningReportMention', props: ['prefer'], render: () => null }
const HelpArticleCallout = component('components/pages/help/HelpArticleCallout.vue', {
  props: ['to', 'lead'],
  bindings: ['article'],
  dependencies: { computed: Vue.computed, getHelpArticle },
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

const guideBodies = Object.fromEntries(guides.map((guide) => [
  `../../data/guides/bodies/${guide.slug}.js`,
  () => import(`../../data/guides/bodies/${guide.slug}.js`).then((module) => module.default),
]))

async function renderGuide(slug: string) {
  const captured: { meta?: Record<string, unknown> } = {}
  const page = component('pages/guides/[slug].vue', {
    bindings: ['GUIDES_PATH', 'GUIDES_HUB_NAME', 'GUIDES_SCREENSHOT_NOTE', 'guide', 'body', 'author', 'publicAssetUrl', 'publishedLabel', 'updatedLabel', 'verifiedLabel', 'toc', 'shouldGoDashboard', 'cta', 'aboutSigning'],
    dependencies: {
      ...nuxtStandIns(slug, captured),
      guideBodies,
      GUIDES_HUB_NAME,
      GUIDES_PATH,
      GUIDES_SCREENSHOT_NOTE,
      getGuide,
      guidePath,
      guideRef,
      guideFigure,
      guideLabel,
      helpRichTextPlain,
      authorPersonJsonLd,
      getAuthor,
      hebrewDateLabel,
    },
    components: { NuxtLink, GuideRichText, GuideTable, GuideFigure, HelpArticleCallout, ContentProvenanceNote, SigningReportMention },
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
  const page = component('pages/guides/index.vue', {
    bindings: ['GUIDES_HUB_NAME', 'GUIDES_PUBLISHED_AT', 'GUIDES_VERIFIED_AT', 'guides', 'guidePath', 'author', 'publicAssetUrl', 'verifiedAt', 'verifiedLabel', 'publishedLabel', 'howItems', 'shouldGoDashboard', 'cta'],
    dependencies: {
      ...nuxtStandIns(null, captured),
      GUIDES_HUB_NAME,
      GUIDES_PATH,
      GUIDES_PUBLISHED_AT,
      GUIDES_VERIFIED_AT,
      guidePath,
      guides,
      TOMER_GAL,
      authorPersonJsonLd,
      hebrewDateLabel,
    },
    components: { NuxtLink, ContentProvenanceNote },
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
const plain = (text: string) => helpRichTextPlain(text, (key: string) => guideLabel(key) ?? key)

describe('workflow guide pages', () => {
  it.each(guides.map((guide) => [guide.slug]))('renders %s with every section, one h1 and its structured data', async (slug) => {
    const guide = getGuide(slug)!
    const body = (await import(`../../data/guides/bodies/${slug}.js`)).default
    const { html, meta } = await renderGuide(slug)

    expect(count(html, /<h1\b/g)).toBe(1)
    expect(html).toContain(escapeHtml(guide.title))
    for (const id of ['chain', 'before', 'steps', 'where', 'plans', 'cannot', 'templates', 'faq', 'related']) {
      expect(html, `${slug}: #${id}`).toContain(`id="${id}"`)
    }
    expect(count(html, /<li id="stage-[a-z]+"/g)).toBe(body.stages.length)
    for (const stage of body.stages) expect(html, `${slug}: ${stage.id}`).toContain(escapeHtml(stage.title))
    expect(count(html, /<dt\b/g)).toBe(body.faq.length + body.facts.length)
    expect(count(html, /<dt class="font-bold text-ink-950"/g)).toBe(body.faq.length)
    for (const item of body.faq) expect(html, item.question).toContain(escapeHtml(item.question))
    expect(count(html, /<table\b/g)).toBeGreaterThanOrEqual(3)
    for (const link of body.related) expect(html, link.to).toContain(`href="${link.to}"`)
    for (const template of body.templates) expect(html, template.slug).toContain(`href="/templates/${template.slug}"`)
    for (const stage of body.stages.filter((entry: { help?: string }) => entry.help)) {
      expect(html, `${slug}: ${stage.help}`).toContain(`href="${stage.help}"`)
    }
    for (const sourceEntry of body.sources) expect(html, sourceEntry.url).toContain(`href="${escapeHtml(sourceEntry.url)}"`)
    if (body.productSources) {
      // A product's own pages get their own heading, after the official sources.
      expect(html).toContain('id="product-sources"')
      expect(html.indexOf('id="product-sources"')).toBeGreaterThan(html.indexOf('id="sources"'))
      expect(html).toContain(escapeHtml(body.productSources.title))
      for (const sourceEntry of body.productSources.items) expect(html, sourceEntry.url).toContain(`href="${escapeHtml(sourceEntry.url)}"`)
    }
    else {
      expect(html).not.toContain('id="product-sources"')
    }
    expect(html).toContain(`<time datetime="${guide.publishedAt}">`)
    expect(html).toContain('data-testid="guide-byline"')
    expect(html).toContain('href="/authors/tomer-gal"')
    expect(html).toContain(`data-verified="${guide.provenance.lastVerified}"`)
    expect(html).toContain(`data-extra="${escapeHtml(GUIDES_SCREENSHOT_NOTE)}"`)
    expect(html).toContain(`href="#route-register?template=${guide.cta.template}&amp;ref=${guideRef(slug)}"`)
    expect(html).toContain(`href="${GUIDES_PATH}"`)
    expect(html.match(/href="\/[^"]*[?&]ref=/g) ?? []).toEqual([])

    const text = visibleText(html)
    expect(text, slug).not.toMatch(/\[\[|\]\]|\]\(/)
    for (const stage of body.stages) {
      for (const label of (stage.steps || []).flatMap((step: string) => parseHelpRichText(step)).filter((part: { type: string }) => part.type === 'label')) {
        expect(text, `${slug}: ${label.key}`).toContain(escapeHtml(guideLabel(label.key)!))
      }
    }

    // Every screenshot sits with the stage it shows; the first one is the page's primary image.
    const figures = [body.chain.figure, ...body.stages.flatMap((stage: { figures?: string[] }) => stage.figures || [])].filter(Boolean) as string[]
    expect(count(html, /data-testid="guide-figure"/g), slug).toBe(figures.length)
    for (const key of figures) {
      const shot = guideFigure(key)!
      expect(html, `${slug}: ${key}`).toContain(captureSourcesHtml(shot, articleCaptureSizes(shot.display)))
      expect(html, `${slug}: ${key}`).toContain(`src="${shot.jpg}" alt="${escapeHtml(shot.alt)}" width="${shot.width}" height="${shot.height}"`)
      expect(html, `${slug}: ${key}`).toContain(escapeHtml(shot.caption))
    }
    // The primary image sits below the fold on a phone and on a desktop, so it is not fetched first.
    expect(html).toContain(`src="${guideFigure(guide.primaryFigure)!.jpg}" alt="${escapeHtml(guideFigure(guide.primaryFigure)!.alt)}" width="${guideFigure(guide.primaryFigure)!.width}" height="${guideFigure(guide.primaryFigure)!.height}" loading="lazy" fetchpriority="auto"`)

    expect(meta.title).toBe(guide.metaTitle)
    expect(meta.description).toBe(guide.metaDescription)
    expect(Vue.unref(meta.canonical)).toBe(`https://formy.test/guides/${slug}`)
    expect(meta.breadcrumbs).toEqual([
      { name: 'בית', url: '/' },
      { name: GUIDES_HUB_NAME, url: GUIDES_PATH },
      { name: guide.breadcrumb, url: `/guides/${slug}` },
    ])
    const nodes = Vue.unref(meta.extraJsonLd) as Array<Record<string, any>>
    expect(nodes.map((node) => node['@type'])).toEqual(['WebPage', 'Article', 'HowTo', 'FAQPage'])
    const [webPage, article, howTo, faq] = nodes
    const lead = guideFigure(guide.primaryFigure)!
    const image = { '@type': 'ImageObject', url: `https://formy.test${lead.jpg}`, width: lead.width, height: lead.height, caption: lead.caption }
    expect(webPage).toMatchObject({ url: `https://formy.test/guides/${slug}`, primaryImageOfPage: image, dateModified: guide.updatedAt, inLanguage: 'he-IL' })
    expect(article).toMatchObject({
      headline: guide.title,
      datePublished: guide.publishedAt,
      dateModified: guide.updatedAt,
      image,
      articleSection: GUIDES_HUB_NAME,
      publisher: { '@id': 'https://formy.test/#organization' },
    })
    expect(article.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', url: 'https://formy.test/authors/tomer-gal' })
    expect(article.isPartOf.url).toBe('https://formy.test/guides')
    // The HowTo and FAQPage mirror what the page shows, word for word.
    expect(howTo.step.map((step: { name: string }) => step.name)).toEqual(body.stages.map((stage: { title: string }) => stage.title))
    // A step's image is the screenshot shown in that stage, when it has one.
    expect(howTo.step.map((step: { image?: string }) => step.image ?? null)).toEqual(body.stages.map((stage: { figures?: string[] }) => (
      stage.figures?.length ? `https://formy.test${guideFigure(stage.figures[0])!.jpg}` : null
    )))
    const squeeze = (value: string) => value.replace(/\s+/g, '')
    for (const step of howTo.step) expect(squeeze(text)).toContain(squeeze(escapeHtml(step.text)))
    expect(faq.mainEntity.map((item: { name: string }) => item.name)).toEqual(body.faq.map((item: { question: string }) => item.question))
    expect(faq.mainEntity.map((item: { acceptedAnswer: { text: string } }) => item.acceptedAnswer.text))
      .toEqual(body.faq.map((item: { answer: string }) => plain(item.answer)))
  })

  it('answers 404 for a slug that is not in the catalog', async () => {
    await expect(renderGuide('no-such-guide')).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('the workflow guides hub', () => {
  it('lists every guide, with the byline, the provenance note and a CollectionPage', async () => {
    const { html, meta } = await renderHub()
    expect(count(html, /<h1\b/g)).toBe(1)
    expect(html).toContain('data-testid="guides-answer"')
    for (const guide of guides) {
      expect(html, guide.slug).toContain(`href="${guidePath(guide.slug)}"`)
      expect(html, guide.slug).toContain(escapeHtml(guide.summary))
    }
    for (const to of ['/help', '/features', '/solutions', '/authors/tomer-gal']) expect(html, to).toContain(`href="${to}"`)
    expect(html).toContain(`data-verified="${GUIDES_VERIFIED_AT}"`)
    expect(html).toContain('href="#route-register?ref=guides"')
    expect(Vue.unref(meta.canonical)).toBe('https://formy.test/guides')
    expect(meta.breadcrumbs).toEqual([{ name: 'בית', url: '/' }, { name: GUIDES_HUB_NAME, url: GUIDES_PATH }])
    const [collection] = Vue.unref(meta.extraJsonLd) as Array<Record<string, any>>
    expect(collection['@type']).toBe('CollectionPage')
    expect(collection.mainEntity.numberOfItems).toBe(guides.length)
    expect(collection.mainEntity.itemListElement.map((item: { url: string }) => item.url))
      .toEqual(guides.map((guide) => `https://formy.test${guidePath(guide.slug)}`))
    expect(collection.author).toMatchObject({ '@type': 'Person', name: 'תומר גל' })
    expect(auditTitle(meta.title as string)).toEqual([])
    expect(renderTitleWithBrand(meta.title as string).length).toBeLessThanOrEqual(DESKTOP_TITLE_BUDGET)
    expect(auditDescription(meta.description as string)).toEqual([])
    expect(auditMobileDescription(meta.description as string, GUIDES_HUB_NAME)).toEqual([])
  })
})
