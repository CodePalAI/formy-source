import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'

import { TOMER_GAL, authorPersonJsonLd, getAuthor } from '../../data/authors.js'
import {
  DEVELOPERS_HUB_NAME,
  DEVELOPERS_PATH,
  DEVELOPERS_PUBLISHED_AT,
  DEVELOPERS_VERIFIED_AT,
  developerDocPath,
  developerDocRef,
  developerDocs,
  getDeveloperDoc,
} from '../../data/developers/catalog.js'
import { HUB, HUB_INTRO_HE } from '../../data/developers/hub.js'
import { developerBodyFigures } from '../../lib/developers/body-figures.js'
import { developerRichTextPlain, parseDeveloperRichText } from '../../lib/developers/rich-text.js'
import { englishDateLabel } from '../../lib/seo/content-provenance-note.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { importDuringHydration } from '../../lib/browser/hydration-import.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

// The developer docs as the server renders them, without a Nuxt build: each
// SFC's template is compiled and its <script setup> runs with the real data
// modules and stand-ins for the Nuxt composables, as the workflow guides are
// rendered in workflow-guides-render.test.ts.

const clientRoot = resolve(__dirname, '../..')
const source = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor

function sfc(path: string) {
  const { descriptor } = parse(source(path))
  const render = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
  const body = descriptor.scriptSetup!.content
    .replace(/^import\s[\s\S]*?\sfrom\s+'[^']+'\s*$/gm, '')
    .replace(/import\.meta\.glob\([^)]*\)/, 'developerBodies')
  expect(body, path).not.toMatch(/^import\s/m)
  return { render, body }
}

function component(path: string, { props = [] as string[] | Record<string, unknown>, bindings, dependencies, components = {} }: { props?: string[] | Record<string, unknown>, bindings: string[], dependencies: Record<string, unknown>, components?: Record<string, unknown> }) {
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
  props: ['lastVerified', 'author', 'extra', 'locale'],
  setup: (props) => () => Vue.h('p', { 'data-testid': 'content-provenance-note', 'data-verified': props.lastVerified, 'data-locale': props.locale }),
})

// As the SFCs declare them, defaults included.
const DevRichText = component('components/pages/developers/DevRichText.vue', {
  props: { text: { type: String, required: true }, tag: { type: String, default: 'span' } },
  bindings: ['parts'],
  dependencies: { computed: Vue.computed, parseDeveloperRichText },
  components: { NuxtLink },
})
const DevCode = component('components/pages/developers/DevCode.vue', {
  props: { code: { type: String, required: true }, lang: { type: String, default: 'text' }, title: { type: String, default: '' }, caption: { type: String, default: '' } },
  bindings: ['languageName', 'copied', 'announcement', 'copyCode'],
  dependencies: { computed: Vue.computed, onBeforeUnmount: Vue.onBeforeUnmount, ref: Vue.ref },
  components: { DevRichText },
})
const DevTable = component('components/pages/developers/DevTable.vue', {
  props: ['table'],
  bindings: [],
  dependencies: {},
  components: { DevRichText },
})
const DevBlocks = component('components/pages/developers/DevBlocks.vue', {
  props: ['blocks'],
  bindings: ['publicAssetUrl'],
  dependencies: { usePublicAssetUrl: () => (path: string) => path },
  components: { CaptureSources, DevCode, DevRichText, DevTable },
})

const standIns = (slug: string | null, captured: { meta?: Record<string, unknown>, head?: unknown }) => ({
  computed: Vue.computed,
  ref: Vue.ref,
  shallowRef: Vue.shallowRef,
  definePageMeta: () => {},
  defineRouteRules: () => {},
  useHead: (head: unknown) => { captured.head = head },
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

const developerBodies = Object.fromEntries(developerDocs.map((doc) => [
  `../../data/developers/pages/${doc.slug}.js`,
  () => import(`../../data/developers/pages/${doc.slug}.js`).then((module) => module.default),
]))

async function ssr(page: ReturnType<typeof component>) {
  const app = Vue.createSSRApp(page)
  const warnings: string[] = []
  const errors: unknown[] = []
  app.config.warnHandler = (message) => warnings.push(message)
  app.config.errorHandler = (error) => { errors.push(error) }
  const html = await renderToString(app)
  if (errors.length) throw errors[0]
  expect(warnings).toEqual([])
  return html
}

async function renderDoc(slug: string) {
  const captured: { meta?: Record<string, unknown>, head?: unknown } = {}
  const page = component('pages/developers/[slug].vue', {
    bindings: ['DEVELOPERS_PATH', 'DEVELOPERS_HUB_NAME', 'doc', 'body', 'author', 'authorName', 'authorRole', 'publicAssetUrl', 'publishedLabel', 'updatedLabel', 'toc', 'shouldGoDashboard', 'cta'],
    dependencies: {
      ...standIns(slug, captured),
      developerBodies,
      DEVELOPERS_HUB_NAME,
      DEVELOPERS_PATH,
      developerDocPath,
      developerDocRef,
      getDeveloperDoc,
      developerRichTextPlain,
      developerBodyFigures,
      authorPersonJsonLd,
      getAuthor,
      englishDateLabel,
    },
    components: { NuxtLink, DevBlocks, DevRichText, ContentProvenanceNote },
  })
  return { html: await ssr(page), captured }
}

async function renderHub() {
  const captured: { meta?: Record<string, unknown>, head?: unknown } = {}
  const page = component('pages/developers/index.vue', {
    bindings: ['DEVELOPERS_HUB_NAME', 'DEVELOPERS_PUBLISHED_AT', 'DEVELOPERS_VERIFIED_AT', 'HUB', 'HUB_INTRO_HE', 'developerDocs', 'developerDocPath', 'author', 'authorName', 'authorRole', 'publicAssetUrl', 'publishedLabel', 'shouldGoDashboard', 'cta'],
    dependencies: {
      ...standIns(null, captured),
      DEVELOPERS_HUB_NAME,
      DEVELOPERS_PATH,
      DEVELOPERS_PUBLISHED_AT,
      DEVELOPERS_VERIFIED_AT,
      developerDocPath,
      developerDocs,
      HUB,
      HUB_INTRO_HE,
      TOMER_GAL,
      authorPersonJsonLd,
      englishDateLabel,
    },
    components: { NuxtLink, DevCode, DevRichText, DevTable, ContentProvenanceNote },
  })
  return { html: await ssr(page), captured }
}

const count = (html: string, pattern: RegExp) => (html.match(pattern) || []).length
const jsonLd = (meta: Record<string, unknown>) => (meta.extraJsonLd as { value: Array<Record<string, any>> }).value

describe('developer doc pages', () => {
  it.each(developerDocs.map((doc) => [doc.slug]))('renders %s in English, with every section, one h1 and its structured data', async (slug) => {
    const doc = getDeveloperDoc(slug)!
    const body = (await import(`../../data/developers/pages/${slug}.js`)).default
    const { html, captured } = await renderDoc(slug)
    const meta = captured.meta!

    expect(count(html, /<h1\b/g)).toBe(1)
    expect(html).toContain(doc.title)
    expect(captured.head).toEqual({ htmlAttrs: { lang: 'en', dir: 'ltr' } })
    for (const section of body.sections) {
      expect(html, section.id).toContain(`id="${section.id}"`)
      expect(html, section.id).toContain(section.heading.replaceAll("'", '&#39;'))
    }
    // No raw markup reaches the page.
    expect(html).not.toMatch(/\[\[|\]\]\(/)
    // Hebrew interface labels are marked as Hebrew, right to left.
    if (/\[\[(?!ext:)/.test(JSON.stringify(body))) expect(html).toMatch(/<bdi lang="he" dir="rtl"/)
    // Each screenshot offers its copies at the width the doc's column shows it.
    for (const figure of body.sections.flatMap((section: { blocks?: { figure?: { jpg: string, webp: string } }[] }) => section.blocks || []).map((block) => block.figure).filter(Boolean) as { jpg: string, webp: string }[]) {
      expect(html, figure.jpg).toContain(captureSourcesHtml(figure, '(min-width: 1024px) 680px, calc(100vw - 2.5rem)'))
    }
    // Tables have header cells and row headers.
    if (html.includes('<table')) {
      expect(html).toContain('scope="col"')
      expect(html).toContain('scope="row"')
    }
    // The CTA names the page in its signup ref.
    expect(html).toContain(`ref=${developerDocRef(slug)}`)

    expect(meta.title).toBe(doc.metaTitle)
    expect(meta.description).toBe(doc.metaDescription)
    expect(meta.ogLocale).toBe('en_US')
    const nodes = jsonLd(meta)
    const article = nodes.find((node) => node['@type'] === 'TechArticle')!
    expect(article.headline).toBe(doc.title)
    expect(article.inLanguage).toBe('en')
    expect(article.dateModified).toBe(doc.updatedAt)
    expect(article.author.url).toBe('https://formy.test/authors/tomer-gal')
    expect(article.publisher).toEqual({ '@id': 'https://formy.test/#organization' })
    const faq = nodes.find((node) => node['@type'] === 'FAQPage')!
    expect(faq.mainEntity.map((item: { name: string }) => item.name)).toEqual(body.faq.map((item: { question: string }) => item.question))
    for (const item of body.faq) expect(html).toContain(item.question.replaceAll("'", '&#39;'))
    expect(JSON.stringify(nodes)).not.toMatch(/speakable|aggregateRating/)
  })

  it('answers 404 for a slug that is not in the catalog', async () => {
    await expect(renderDoc('nope')).rejects.toMatchObject({ statusCode: 404 })
  })

  it('renders the hub with its Hebrew introduction, every doc and a CollectionPage', async () => {
    const { html, captured } = await renderHub()
    expect(count(html, /<h1\b/g)).toBe(1)
    expect(html).toMatch(/<section lang="he" dir="rtl"/)
    expect(html).toContain(HUB_INTRO_HE.heading)
    for (const doc of developerDocs) expect(html).toContain(`href="${developerDocPath(doc.slug)}"`)
    expect(html).toContain('ref=developers')
    expect(captured.head).toEqual({ htmlAttrs: { lang: 'en', dir: 'ltr' } })
    const collection = jsonLd(captured.meta!).find((node) => node['@type'] === 'CollectionPage')!
    expect(collection.mainEntity.numberOfItems).toBe(developerDocs.length)
    expect(collection.inLanguage).toBe('en')
  })
})
