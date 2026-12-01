// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, reactive, ref, Suspense, toValue, type Component } from 'vue'
import { renderToString } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import { getQuery } from 'h3'
import { mockComponent, mockNuxtImport, registerEndpoint } from '@nuxt/test-utils/runtime'
import { clearNuxtState, useNuxtApp, useState } from '#imports'
import TemplatePage from '../../pages/templates/[slug].vue'
import { buildGlobalJsonLdGraph } from '../../lib/seo/global-jsonld.js'
import { pageImageKey } from '../../lib/seo/page-images.js'
import { templateRenderHash } from '../../lib/seo/template-page-images.js'
import { findDanglingIdReferences } from '../../lib/seo/serp-appearance.js'
import { TEMPLATE_COVER_HERO_SIZES } from '../../lib/templates/template-cover.js'
import { ogCardForTemplateSlug } from '../../data/seo/og-cards.js'

/**
 * What a template's own data files do to /templates/<slug>, rendered the way
 * the server renders it: the tutorial video (client/data/templates/videos),
 * the page override (client/data/templates/pages), the cover
 * (client/data/templates/covers) and the related-template cards. Every slug and file here is a fixture; no real template ships data
 * from this test. The page without any of them is pinned byte-for-byte by
 * template-page-extras.spec.ts.
 */

const ORIGIN = 'https://formy.example'
const MEDIA_BASE = 'https://assets.formy.example/media/templates/'

const VIDEO_SLUG = 'synthetic-template-with-video'
const HERO_SLUG = 'synthetic-template-with-hero-video'
const PORTRAIT_SLUG = 'synthetic-template-with-portrait-video'
const HERO_PORTRAIT_SLUG = 'synthetic-template-with-hero-portrait-video'
const OVERRIDE_SLUG = 'synthetic-template-with-override'
const RELATED_SLUG = 'synthetic-template-with-related'
const COVER_SLUG = 'synthetic-template-with-cover'
const COVER_HERO_VIDEO_SLUG = 'synthetic-template-with-cover-and-hero-video'
const UNUSABLE_COVER_SLUG = 'synthetic-template-with-unusable-cover'
const COVER_VIDEO_SLUG = 'synthetic-template-with-cover-and-video'
// A government form with a share card of its own (data/seo/og-cards.js).
const BRANDED_COVER_SLUG = 'form-250'
const COVER_ALT = 'אישה מחייכת מחזיקה טלפון ליד שולחן עבודה מואר בשמש של בוקר'

const fixtures = vi.hoisted(() => {
  const video = (slug: string, extra: Record<string, unknown> = {}) => ({
    schema: 1,
    slug,
    version: 'a1b2c3d4',
    recordedAt: '2026-10-05T10:00:00Z',
    uploadDate: '2026-10-06',
    title: 'סרטון הדגמה: ממלאים וחותמים על התבנית מהנייד',
    description: 'בסרטון רואים איך פותחים את התבנית, ממלאים את כל הפרטים בטלפון, חותמים בשדה החתימה ושולחים את הטופס המוכן, וגם איפה מוצאים אחר כך את התשובות.',
    duration: 47.3,
    width: 1280,
    height: 720,
    media: {
      video: `${slug}.a1b2c3d4.mp4`,
      poster: { jpg: `${slug}.a1b2c3d4.jpg`, webp: `${slug}.a1b2c3d4.webp`, avif: `${slug}.a1b2c3d4.avif` },
      captions: `${slug}.a1b2c3d4.he.vtt`,
      bytes: { video: 5123456, jpg: 123456, webp: 61234, avif: 40123, captions: 1200 },
    },
    portrait: null,
    chapters: [
      { start: 0, title: 'פתיחה' },
      { start: 12.4, title: 'ממלאים את הפרטים' },
      { start: 30.2, title: 'חותמים ושולחים' },
    ],
    cues: [
      { start: 0.3, end: 4.6, text: 'כך ממלאים את התבנית מהנייד.' },
      { start: 5, end: 9.5, text: 'פותחים את הקישור ומתחילים.' },
      { start: 12.6, end: 17, text: 'ממלאים שם, תאריך ופרטי קשר.' },
      { start: 30.4, end: 36, text: 'חותמים באצבע ושולחים.' },
    ],
    placement: 'after-preview',
    youtubeId: null,
    placements: [],
    ...extra,
  })
  const portrait = (slug: string) => ({
    video: `${slug}-portrait.b5c6d7e8.mp4`,
    poster: { jpg: `${slug}-portrait.b5c6d7e8.jpg`, webp: `${slug}-portrait.b5c6d7e8.webp`, avif: `${slug}-portrait.b5c6d7e8.avif` },
    captions: `${slug}-portrait.b5c6d7e8.he.vtt`,
    duration: 47.2,
    width: 720,
    height: 1280,
  })
  const cover = (slug: string, extra: Record<string, unknown> = {}) => ({
    schema: 1,
    slug,
    version: 'c0ffee12',
    alt: 'אישה מחייכת מחזיקה טלפון ליד שולחן עבודה מואר בשמש של בוקר',
    bytes: { avif: 81000, webp: 120000, jpg: 180000, avif640: 28000, webp640: 41000, jpg640: 66000, og: 190000 },
    ...extra,
  })
  return {
    videos: {} as Record<string, unknown>,
    pages: {} as Record<string, unknown>,
    covers: {} as Record<string, unknown>,
    make: { video, portrait, cover },
  }
})

fixtures.videos[VIDEO_SLUG] = fixtures.make.video(VIDEO_SLUG)
fixtures.videos[HERO_SLUG] = fixtures.make.video(HERO_SLUG, { placement: 'hero', youtube_id: 'dQw4w9WgXcQ' })
fixtures.videos[PORTRAIT_SLUG] = fixtures.make.video(PORTRAIT_SLUG, { portrait: fixtures.make.portrait(PORTRAIT_SLUG) })
fixtures.videos[HERO_PORTRAIT_SLUG] = fixtures.make.video(HERO_PORTRAIT_SLUG, { placement: 'hero', portrait: fixtures.make.portrait(HERO_PORTRAIT_SLUG) })
fixtures.covers[COVER_SLUG] = fixtures.make.cover(COVER_SLUG)
fixtures.covers[COVER_HERO_VIDEO_SLUG] = fixtures.make.cover(COVER_HERO_VIDEO_SLUG)
fixtures.videos[COVER_HERO_VIDEO_SLUG] = fixtures.make.video(COVER_HERO_VIDEO_SLUG, { placement: 'hero' })
fixtures.covers[COVER_VIDEO_SLUG] = fixtures.make.cover(COVER_VIDEO_SLUG)
fixtures.videos[COVER_VIDEO_SLUG] = fixtures.make.video(COVER_VIDEO_SLUG)
fixtures.covers[BRANDED_COVER_SLUG] = fixtures.make.cover(BRANDED_COVER_SLUG)
fixtures.covers[UNUSABLE_COVER_SLUG] = fixtures.make.cover(UNUSABLE_COVER_SLUG, { alt: 'תמונה' })
fixtures.pages[OVERRIDE_SLUG] = {
  schema: 1,
  slug: OVERRIDE_SLUG,
  h1: 'כותרת סינתטית מקובץ הדף',
  intro: 'פסקת פתיחה סינתטית שעונה מיד על השאלה של מי שהגיע לדף, לפני כל דבר אחר.',
  questions: [
    { question: 'שאלה סינתטית ראשונה?', answer: 'תשובה סינתטית ראשונה.' },
    { question: 'שאלה סינתטית שנייה?', answer: 'תשובה סינתטית שנייה.' },
  ],
  sources: [
    { title: 'מקור סינתטי ראשון', url: 'https://www.gov.il/he/departments/synthetic-guide', publisher: 'רשות סינתטית', accessed: '2026-10-05' },
    { title: 'מקור סינתטי שני', url: 'https://www.btl.gov.il/synthetic' },
  ],
  keywords: ['ביטוי סינתטי ראשון', 'ביטוי סינתטי שני'],
  last_reviewed: '2026-10-05',
  official_source: {
    url: 'https://www.gov.il/he/service/synthetic-form',
    name: 'טופס סינתטי',
    publisher: 'רשות סינתטית',
    date_modified: '2026-08-09',
  },
}

vi.mock('~/lib/templates/template-page-registry.js', async () => {
  const { validateTemplatePageOverride, validateTemplateVideo, readTemplatePageOverride, readTemplateVideo, usableTemplateCover }
    = await import('~/lib/templates/template-page-validation.js')
  const read = (slug: string) => {
    const videoData = fixtures.videos[slug]
    const pageData = fixtures.pages[slug]
    const coverData = fixtures.covers[slug]
    if (videoData) {
      const { errors } = validateTemplateVideo(videoData, { slug })
      if (errors.length) throw new Error(`fixture video for ${slug} is invalid: ${errors.join('; ')}`)
    }
    if (pageData) {
      const { errors } = validateTemplatePageOverride(pageData, { slug })
      if (errors.length) throw new Error(`fixture page for ${slug} is invalid: ${errors.join('; ')}`)
    }
    const video = videoData ? readTemplateVideo(videoData, { slug }) : null
    const override = pageData ? readTemplatePageOverride(pageData, { slug }) : null
    // As the registry does, a cover file it cannot use is left out.
    const cover = coverData ? usableTemplateCover(coverData, { slug }) : null
    return video || override || cover ? { video, override, cover } : null
  }
  return {
    hasTemplatePageExtras: (slug: string) => Boolean(fixtures.videos[slug] || fixtures.pages[slug] || fixtures.covers[slug]),
    loadTemplatePageExtras: async (slug: string) => read(slug),
  }
})

const template = ref(makeTemplate(VIDEO_SLUG))

function makeTemplate(slug: string, extra: Record<string, unknown> = {}) {
  return {
    slug, name: 'Synthetic template', short_description: 'Synthetic short description',
    description: '<h2 id="about">About</h2><p>Synthetic body.</p>', creator_id: null,
    questions: [{ question: 'Synthetic question?', answer: 'Synthetic answer.' }],
    related_templates: [] as string[], industries: [], types: [],
    fill_cta_url: null as string | null,
    structure: {
      title: 'Synthetic form', language: 'he', layout_rtl: true,
      properties: [{ id: 'name', name: 'Name', type: 'text' }],
    } as object | null,
    ...extra,
  }
}

const route = vi.hoisted(() => ({ value: null as null | Record<string, unknown> }))
const routeState = reactive({ path: '/', fullPath: '/', name: 'templates-slug', params: {} as Record<string, string>, query: {} as Record<string, string>, hash: '', meta: {} })
route.value = routeState

mockNuxtImport('useRoute', () => () => route.value)
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(null) }) }))
mockNuxtImport('useCurrentActor', () => () => ({ isLocalActorMode: { value: false } }))
mockNuxtImport('useInternalNavigationRef', () => () => ref(null))
mockNuxtImport('useTemplates', () => () => ({
  detail: () => ({
    data: template, isPending: ref(false), isFetching: ref(false), refetch: vi.fn(), suspense: () => Promise.resolve(),
  }),
}))
mockNuxtImport('useAppDirection', () => () => ({ direction: ref('rtl'), isRtl: ref(true) }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  app: { cdnURL: '' },
  public: { appName: 'Formy', appUrl: 'https://formy.example', templateMedia: { baseUrl: 'https://assets.formy.example/media/templates/' } },
}))
const captured = vi.hoisted(() => ({ heads: [] as unknown[], seo: [] as unknown[] }))
mockNuxtImport('useOpnSeoMeta', () => (input: unknown) => { captured.seo.push(input) })
mockNuxtImport('useHead', () => (input: unknown) => { captured.heads.push(input) })

vi.mock('~/composables/usePlanMatrix', () => ({
  usePlanMatrix: () => ({ free: ref({ signedLimit: 8 }) }),
}))
vi.mock('~/composables/data/useTemplateRequestState', () => ({
  useTemplateRequestState: () => ({ unavailable: ref(false) }),
}))
// Related cards are localized from the card index; these synthetic templates
// have Hebrew card copy there, as every listed template does.
vi.mock('~/lib/templates/template-card-index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/lib/templates/template-card-index.js')>()
  const he = {
    'synthetic-related-one': { name: 'Related one', short_description: 'First related' },
    'synthetic-related-two': { name: 'Related two', short_description: 'Second related', image_url: 'https://cdn.example.test/two.png' },
  }
  return { ...actual, loadTemplateCardIndex: () => Promise.resolve({ he, ownHe: he, local: [] }) }
})
vi.mock('~/lib/forms/public-page.js', () => ({
  useDarkMode: () => ref(false), handleDarkMode: vi.fn(),
}))
vi.mock('~/components/app/Breadcrumb.vue', () => ({
  default: { template: '<div><slot name="left" /><slot name="right" /></div>' },
}))
vi.mock('~/components/global/TrackClick.vue', () => ({
  default: { template: '<div><slot /></div>' },
}))
vi.mock('~/components/open/forms/OpenCompleteForm.vue', () => ({
  default: { template: '<div data-form-preview />' },
}))
vi.mock('~/components/open/forms/components/templates/FormTemplateModal.vue', () => ({
  default: { template: '<div data-template-modal />' },
}))
vi.mock('~/components/pages/templates/TemplateTags.vue', () => ({
  default: { template: '<span />' },
}))
vi.mock('~/components/landing/LandingContact.vue', () => ({
  default: { template: '<div data-contact />' },
}))
mockComponent('NuxtLink', async () => (await import('vue-router')).RouterLink)
mockComponent('SiteFooter', { template: '<div />' })
mockComponent('LandingIcon', { template: '<span />' })

const components = {
  UButton: defineComponent({
    props: ['to', 'href', 'label'],
    setup: (props, { slots }) => () => props.to
      ? h(RouterLink, { to: props.to }, () => [props.label, slots.default?.()])
      : h(props.href ? 'a' : 'button', { href: props.href }, [props.label, slots.default?.()]),
  }),
  UIcon: defineComponent({ render: () => h('span') }),
}

const cardRequests: string[] = []
let cardResponse: () => unknown = () => ({ cards: [], complete: true })
registerEndpoint('/_templates/cards', (event) => {
  cardRequests.push(String(getQuery(event).slugs))
  return cardResponse()
})

// The related cards' thumbnails (composables/useTemplateThumbs.js).
let thumbRequests = 0
let thumbResponse: () => unknown = () => ({ thumbs: {}, complete: true })
registerEndpoint('/_templates/thumbs', () => {
  thumbRequests += 1
  return thumbResponse()
})
const THUMB = [780, 1688, '390.a1a1a1a1a1a1.avif', '390.b2b2b2b2b2b2.webp', '780.c3c3c3c3c3c3.avif', '780.d4d4d4d4d4d4.webp']

async function routerFor(path: string) {
  const blank = { render: () => null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/templates', name: 'templates', component: blank },
      { path: '/templates/:slug', name: 'templates-slug', component: blank },
      { path: '/templates/types/:slug', name: 'templates-types-slug', component: blank },
      { path: '/templates/industries/:slug', name: 'templates-industries-slug', component: blank },
      { path: '/forms/create', name: 'forms-create', component: blank },
      { path: '/forms/create/guest', name: 'forms-create-guest', component: blank },
      { path: '/register', name: 'register', component: blank },
      { path: '/:pathMatch(.*)*', component: blank },
    ],
  })
  await router.push(path)
  return router
}

async function ssr(slug: string, { query = {} as Record<string, string>, extra = {} as Record<string, unknown> } = {}, component: Component = TemplatePage) {
  template.value = makeTemplate(slug, extra)
  const search = new URLSearchParams(query).toString()
  const path = `/templates/${slug}${search ? `?${search}` : ''}`
  Object.assign(routeState, { path: `/templates/${slug}`, fullPath: path, params: { slug }, query })
  captured.heads.length = 0
  captured.seo.length = 0
  const root = defineComponent({ render: () => h(Suspense, null, { default: () => h(component) }) })
  return renderToString(root, {
    global: {
      plugins: [await routerFor(path)],
      mocks: { $t: (key: string) => key },
      components,
    },
  })
}

type JsonLdNode = Record<string, any>

function headScripts() {
  return captured.heads.flatMap((input) => {
    const head = toValue(input) as { script?: Array<{ key?: string, innerHTML?: string }> } | undefined
    return (head?.script || []).map(script => ({ key: script.key, json: JSON.parse(String(script.innerHTML)) as JsonLdNode }))
  })
}

function jsonLdNodes() {
  return headScripts().flatMap(({ json }) => json['@graph'] || [json]) as JsonLdNode[]
}

function heroPreloads() {
  return captured.heads.flatMap((input) => {
    const head = toValue(input) as { link?: Array<Record<string, unknown>> } | undefined
    return head?.link || []
  }).filter(link => String(link.key).startsWith('template-hero-image'))
}

// The opening tags of the elements with this test id, in document order.
const tagsWith = (html: string, testId: string) => html.match(new RegExp(`<[a-z]+[^>]*data-testid="${testId}"[^>]*>`, 'g')) || []
const attribute = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? null
const PORTRAIT_QUERY = '(max-width: 639.98px) and (orientation: portrait)'

// What the page passes to useOpnSeoMeta: an object, or a function returning one.
const seoInputs = () => captured.seo.map(input => toValue(input) as Record<string, unknown>)

function seoMeta() {
  return seoInputs().map(input => Object.fromEntries(Object.entries(input)
    .map(([key, value]) => [key, typeof value === 'function' ? value() : value])))
    .reduce((merged, next) => ({ ...merged, ...next }), {}) as Record<string, any>
}

// The page graph together with the site-wide Organization/WebSite nodes the
// layout emits, so a reference to either resolves the way it does live.
function fullGraph() {
  return { '@graph': [...(buildGlobalJsonLdGraph({ origin: ORIGIN, appName: 'Formy' })?.['@graph'] || []), ...jsonLdNodes()] }
}

// The form preview card under the hero.
const PREVIEW = 'data-testid="template-preview-clip"'

const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

beforeEach(() => {
  clearNuxtState()
  cardRequests.length = 0
  cardResponse = () => ({ cards: [], complete: true })
  thumbRequests = 0
  thumbResponse = () => ({ thumbs: {}, complete: true })
})

describe('a template page with a tutorial video', () => {
  it('renders the video after the form preview, poster first and nothing loading', async () => {
    const html = await ssr(VIDEO_SLUG)

    const preview = html.indexOf(PREVIEW)
    const video = html.indexOf('data-testid="template-video"')
    expect(preview).toBeGreaterThan(-1)
    expect(video).toBeGreaterThan(preview)
    expect(html.indexOf('data-placement="section"')).toBeGreaterThan(preview)

    expect(html).toContain('preload="none"')
    expect(html).not.toMatch(/\sautoplay/)
    expect(html).toContain(`src="${MEDIA_BASE}${VIDEO_SLUG}.a1b2c3d4.mp4"`)
    expect(html).toContain(`srcset="${MEDIA_BASE}${VIDEO_SLUG}.a1b2c3d4.avif"`)
    expect(html).toContain(`srcset="${MEDIA_BASE}${VIDEO_SLUG}.a1b2c3d4.webp"`)
    expect(html).toContain(`src="${MEDIA_BASE}${VIDEO_SLUG}.a1b2c3d4.jpg"`)
    // Captions come from the page origin, and are off: they are burned in.
    const track = html.match(/<track[^>]*>/)?.[0] || ''
    expect(track).toContain('kind="captions"')
    expect(track).toContain('srclang="he"')
    expect(track).toContain(`src="/video/templates/${VIDEO_SLUG}.a1b2c3d4.he.vtt"`)
    expect(track).not.toMatch(/\sdefault/)
    expect(html).toContain('aspect-ratio:1280 / 720')

    const chapters = html.match(/data-testid="template-video-chapter"/g) || []
    expect(chapters).toHaveLength(3)

    // Until the page is interactive (or without its scripts), the poster and
    // the chapters are links to the file, a chapter's moment in the fragment.
    const file = `${MEDIA_BASE}${VIDEO_SLUG}.a1b2c3d4.mp4`
    const [play] = tagsWith(html, 'template-video-play')
    expect(play).toMatch(/^<a\s/)
    expect(attribute(play!, 'href')).toBe(file)
    expect(attribute(play!, 'type')).toBe('video/mp4')
    expect(attribute(play!, 'role')).toBeNull()
    expect(attribute(play!, 'tabindex')).toBeNull()
    expect(tagsWith(html, 'template-video-chapter').map(tag => [tag.slice(0, 3), attribute(tag, 'href'), attribute(tag, 'role')])).toEqual([
      ['<a ', file, null],
      ['<a ', `${file}#t=12.4`, null],
      ['<a ', `${file}#t=30.2`, null],
    ])
    // Without a 9:16 cut, nothing in the player depends on the screen.
    expect(html.slice(html.indexOf('data-testid="template-video"'))).not.toContain('media=')
    const text = textOf(html)
    expect(text).toContain('0:12 ממלאים את הפרטים')
    expect(text).toContain('כך ממלאים את התבנית מהנייד. פותחים את הקישור ומתחילים.')
    // No YouTube id yet, so no YouTube link.
    expect(html).not.toContain('data-testid="template-video-youtube"')
  })

  it('cues a ?t= deep link without playing it', async () => {
    const html = await ssr(VIDEO_SLUG, { query: { t: '31' } })
    expect(textOf(html)).toContain('צפייה מ-0:31')
    expect(html).toContain('aria-label="צפייה בסרטון: סרטון הדגמה: ממלאים וחותמים על התבנית מהנייד (')
    expect(attribute(tagsWith(html, 'template-video-play')[0]!, 'href')).toBe(`${MEDIA_BASE}${VIDEO_SLUG}.a1b2c3d4.mp4#t=31`)
    expect(html).not.toMatch(/\sautoplay/)

    // The deep link is the same page: the canonical drops ?t=.
    expect(seoMeta().canonical).toBe(`/templates/${VIDEO_SLUG}`)
    const webPage = jsonLdNodes().find(node => node['@type'] === 'WebPage')
    expect(webPage?.url).toBe(`${ORIGIN}/templates/${VIDEO_SLUG}`)
  })

  it('adds a VideoObject to the page graph, linked from the WebPage and the template', async () => {
    await ssr(VIDEO_SLUG)
    const canonical = `${ORIGIN}/templates/${VIDEO_SLUG}`
    const nodes = jsonLdNodes()
    const videos = nodes.filter(node => node['@type'] === 'VideoObject')
    expect(videos).toHaveLength(1)
    const [video] = videos

    expect(video['@id']).toBe(`${canonical}#video`)
    expect(video).toMatchObject({
      name: 'סרטון הדגמה: ממלאים וחותמים על התבנית מהנייד',
      uploadDate: '2026-10-06T00:00:00+03:00',
      duration: 'PT47S',
      contentUrl: `${MEDIA_BASE}${VIDEO_SLUG}.a1b2c3d4.mp4`,
      inLanguage: 'he-IL',
      publisher: { '@id': `${ORIGIN}/#organization` },
      potentialAction: {
        '@type': 'SeekToAction',
        target: `${canonical}?t={seek_to_second_number}`,
        'startOffset-input': 'required name=seek_to_second_number',
      },
    })
    expect(video.thumbnailUrl).toEqual([
      `${MEDIA_BASE}${VIDEO_SLUG}.a1b2c3d4.jpg`,
      `${MEDIA_BASE}${VIDEO_SLUG}.a1b2c3d4.webp`,
      `${MEDIA_BASE}${VIDEO_SLUG}.a1b2c3d4.avif`,
    ])
    expect(video.embedUrl).toBeUndefined()
    expect(video.sameAs).toBeUndefined()
    expect(video.transcript).toContain('כך ממלאים את התבנית מהנייד.')
    expect(video.hasPart.map((clip: JsonLdNode) => [clip['@type'], clip.name, clip.startOffset, clip.endOffset, clip.url])).toEqual([
      ['Clip', 'פתיחה', 0, 12, `${canonical}?t=0`],
      ['Clip', 'ממלאים את הפרטים', 12, 30, `${canonical}?t=12`],
      ['Clip', 'חותמים ושולחים', 30, 48, `${canonical}?t=30`],
    ])

    const webPage = nodes.find(node => node['@type'] === 'WebPage')
    const creativeWork = nodes.find(node => node['@id'] === `${canonical}#template`)
    expect(webPage?.video).toEqual({ '@id': `${canonical}#video` })
    expect(creativeWork?.video).toEqual({ '@id': `${canonical}#video` })

    const ids = nodes.map(node => node['@id']).filter(Boolean)
    expect(new Set(ids).size).toBe(ids.length)
    expect(findDanglingIdReferences(fullGraph())).toEqual([])
  })

  it('puts a hero video in place of the cover, with its YouTube link', async () => {
    const html = await ssr(HERO_SLUG)
    expect(html).toContain('data-placement="hero"')
    expect((html.match(/data-testid="template-video"/g) || [])).toHaveLength(1)
    expect(html.indexOf(PREVIEW)).toBeGreaterThan(-1)
    expect(html.indexOf('data-placement="hero"')).toBeLessThan(html.indexOf(PREVIEW))
    expect(html).toContain('fetchpriority="high"')
    expect(html).toContain('href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"')

    const video = jsonLdNodes().find(node => node['@type'] === 'VideoObject')
    expect(video?.embedUrl).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ')
    expect(video?.sameAs).toEqual(['https://www.youtube.com/watch?v=dQw4w9WgXcQ'])
  })

  // The hero visual is the LCP element, and <head> preloads it. A hero video
  // replaces the cover, so the preload follows it to the poster, at the URL of
  // the <source> the browser picks; preloading the cover would download a
  // photo the page never shows.
  it('preloads a hero video\'s poster in place of the cover it replaces', async () => {
    const cover = '/img/templates/synthetic-cover.jpg'
    const html = await ssr(HERO_SLUG, { extra: { image_url: cover } })

    const avif = html.match(/<source type="image\/avif" srcset="([^"]+)"/)?.[1]
    expect(avif).toBe(`${MEDIA_BASE}${HERO_SLUG}.a1b2c3d4.avif`)
    expect(html).not.toContain(cover)
    expect(heroPreloads()).toEqual([
      { key: 'template-hero-image', rel: 'preload', as: 'image', href: avif, type: 'image/avif', fetchpriority: 'high' },
    ])
  })

  it('keeps preloading the cover when the video sits after the preview', async () => {
    const cover = `${MEDIA_BASE}${COVER_VIDEO_SLUG}-cover.c0ffee12`
    const html = await ssr(COVER_VIDEO_SLUG, { extra: { image_url: '/img/templates/synthetic-stock.jpg' } })

    expect(html).toContain(`src="${cover}.jpg"`)
    expect(heroPreloads()).toEqual([{
      key: 'template-hero-image',
      rel: 'preload',
      as: 'image',
      href: `${cover}.avif`,
      imagesrcset: `${MEDIA_BASE}${COVER_VIDEO_SLUG}-cover-640.c0ffee12.avif 640w, ${cover}.avif 1280w`,
      imagesizes: TEMPLATE_COVER_HERO_SIZES,
      type: 'image/avif',
      fetchpriority: 'high',
    }])
  })

  // The catalog's stock photo is not the template's picture, so a page whose
  // header has no cover or hero video shows none (docs/seo/images/README.md,
  // "The template header").
  it('shows no catalog photo when the video sits after the preview and there is no cover', async () => {
    const stock = '/img/templates/synthetic-stock.jpg'
    const html = await ssr(VIDEO_SLUG, { extra: { image_url: stock } })

    expect(html).not.toContain(stock)
    expect(heroPreloads()).toEqual([])
  })
})

describe('a template page with a 9:16 cut of its video', () => {
  const landscape = (slug: string) => `${MEDIA_BASE}${slug}.a1b2c3d4`
  const upright = (slug: string) => `${MEDIA_BASE}${slug}-portrait.b5c6d7e8`

  it('gives a phone held upright the cut\'s poster, file and box, from the server HTML', async () => {
    const html = await ssr(PORTRAIT_SLUG)
    const player = html.slice(html.indexOf('data-testid="template-video"'))

    const pictureSources = (player.match(/<picture[\s>][\s\S]*?<\/picture>/)?.[0].match(/<source[^>]*>/g) || [])
    expect(pictureSources.map(tag => [attribute(tag, 'media'), attribute(tag, 'type'), attribute(tag, 'srcset')])).toEqual([
      [PORTRAIT_QUERY, 'image/avif', `${upright(PORTRAIT_SLUG)}.avif`],
      [PORTRAIT_QUERY, 'image/webp', `${upright(PORTRAIT_SLUG)}.webp`],
      [PORTRAIT_QUERY, 'image/jpeg', `${upright(PORTRAIT_SLUG)}.jpg`],
      [null, 'image/avif', `${landscape(PORTRAIT_SLUG)}.avif`],
      [null, 'image/webp', `${landscape(PORTRAIT_SLUG)}.webp`],
    ])
    const videoSources = (player.match(/<video[\s\S]*?<\/video>/)?.[0].match(/<source[^>]*>/g) || [])
    expect(videoSources.map(tag => [attribute(tag, 'media'), attribute(tag, 'src')])).toEqual([
      [PORTRAIT_QUERY, `${upright(PORTRAIT_SLUG)}.mp4`],
      [null, `${landscape(PORTRAIT_SLUG)}.mp4`],
    ])
    // The cuts share a timeline, so one captions track serves both.
    expect(player.match(/<track[^>]*>/g)).toHaveLength(1)

    const frame = player.match(/<div[^>]*class="template-video__frame[^"]*"[^>]*>/)?.[0] || ''
    expect(attribute(frame, 'class')?.split(/\s+/)).toEqual(expect.arrayContaining([
      'phone-portrait:mx-auto',
      'phone-portrait:w-(--template-video-portrait-width)',
      'phone-portrait:aspect-(--template-video-portrait-ratio)!',
    ]))
    expect(attribute(frame, 'style')).toBe('aspect-ratio:1280 / 720;--template-video-portrait-ratio:720 / 1280;--template-video-portrait-width:min(100%, calc(80svh * 720 / 1280));')

    // The play link stays the landscape file: a link cannot ask for a shape.
    expect(attribute(tagsWith(html, 'template-video-play')[0]!, 'href')).toBe(`${landscape(PORTRAIT_SLUG)}.mp4`)
  })

  it('keeps search\'s view of the video the 16:9 cut', async () => {
    await ssr(PORTRAIT_SLUG)
    const video = jsonLdNodes().find(node => node['@type'] === 'VideoObject')
    expect(video?.contentUrl).toBe(`${landscape(PORTRAIT_SLUG)}.mp4`)
    expect(video?.thumbnailUrl).toEqual(['jpg', 'webp', 'avif'].map(format => `${landscape(PORTRAIT_SLUG)}.${format}`))
    expect(JSON.stringify(jsonLdNodes())).not.toContain('-portrait.')
  })

  it('preloads one hero poster per shape, so each visitor fetches the one they see', async () => {
    const html = await ssr(HERO_PORTRAIT_SLUG, { extra: { image_url: '/img/templates/synthetic-cover.jpg' } })
    expect(html).toContain(`srcset="${upright(HERO_PORTRAIT_SLUG)}.avif"`)
    expect(heroPreloads()).toEqual([
      {
        key: 'template-hero-image', rel: 'preload', as: 'image', href: `${landscape(HERO_PORTRAIT_SLUG)}.avif`,
        type: 'image/avif', media: `not all and ${PORTRAIT_QUERY}`, fetchpriority: 'high',
      },
      {
        key: 'template-hero-image-portrait', rel: 'preload', as: 'image', href: `${upright(HERO_PORTRAIT_SLUG)}.avif`,
        type: 'image/avif', media: PORTRAIT_QUERY, fetchpriority: 'high',
      },
    ])
  })
})

describe('a template page with a page override', () => {
  it('renders the override over the catalog copy', async () => {
    const html = await ssr(OVERRIDE_SLUG)
    const text = textOf(html)

    expect(text).toContain('כותרת סינתטית מקובץ הדף')
    expect(text).toContain('פסקת פתיחה סינתטית שעונה מיד על השאלה')
    expect(text).not.toContain('Synthetic short description')
    expect(text).toContain('שאלה סינתטית ראשונה?')
    expect(text).toContain('שאלה סינתטית שנייה?')
    expect(text).not.toContain('Synthetic question?')
    expect(text).toContain('עודכן')

    // The visible sources list, after the page's own content.
    expect(html).toContain('id="template-sources-heading"')
    expect(html).toContain('href="https://www.gov.il/he/departments/synthetic-guide"')
    expect(html).toContain('href="https://www.btl.gov.il/synthetic"')
    expect(html.indexOf('id="template-sources-heading"')).toBeGreaterThan(html.indexOf('שאלה סינתטית שנייה?'))

    // The official source note links to the form's own page.
    expect(html).toMatch(/<a href="https:\/\/www\.gov\.il\/he\/service\/synthetic-form"[^>]*data-testid="template-official-source"/)
    expect(html).not.toContain('data-testid="template-video"')
  })

  it('describes only what it shows: the FAQ, sources, keywords and review date', async () => {
    await ssr(OVERRIDE_SLUG)
    const canonical = `${ORIGIN}/templates/${OVERRIDE_SLUG}`
    const nodes = jsonLdNodes()

    const faq = nodes.find(node => node['@type'] === 'FAQPage')
    expect(faq?.mainEntity.map((item: JsonLdNode) => item.name)).toEqual(['שאלה סינתטית ראשונה?', 'שאלה סינתטית שנייה?'])

    const creativeWork = nodes.find(node => node['@id'] === `${canonical}#template`)
    expect(creativeWork?.abstract).toBe('פסקת פתיחה סינתטית שעונה מיד על השאלה של מי שהגיע לדף, לפני כל דבר אחר.')
    expect(JSON.stringify(creativeWork?.citation)).toContain('https://www.gov.il/he/departments/synthetic-guide')
    expect(JSON.stringify(creativeWork?.citation)).toContain('https://www.btl.gov.il/synthetic')
    expect(JSON.stringify(creativeWork?.isBasedOn)).toContain('https://www.gov.il/he/service/synthetic-form')
    expect(String(creativeWork?.keywords)).toContain('ביטוי סינתטי ראשון')
    expect(String(creativeWork?.dateModified)).toContain('2026-10-05')

    expect(nodes.some(node => node['@type'] === 'VideoObject')).toBe(false)
    expect(findDanglingIdReferences(fullGraph())).toEqual([])
  })

  it('leaves a draft revision as the API holds it', async () => {
    const html = await ssr(OVERRIDE_SLUG, { extra: { publicly_listed: false } })
    const text = textOf(html)
    expect(text).not.toContain('כותרת סינתטית מקובץ הדף')
    expect(text).not.toContain('פסקת פתיחה סינתטית')
    expect(text).toContain('Synthetic short description')
    expect(text).toContain('Synthetic question?')
    expect(html).not.toContain('id="template-sources-heading"')
  })
})

describe('a template page with a cover', () => {
  const STOCK = '/img/templates/synthetic-stock.jpg'
  const cover = (slug: string, name: string) => `${MEDIA_BASE}${slug}-${name}.c0ffee12`
  const srcset = (slug: string, format: string) => `${cover(slug, 'cover-640')}.${format} 640w, ${cover(slug, 'cover')}.${format} 1280w`
  // The <picture> around the hero's cover image.
  const heroPicture = (html: string) => {
    const before = html.slice(0, html.indexOf('data-testid="template-hero-cover"'))
    return before.slice(before.lastIndexOf('<picture'))
  }

  it('shows the cover in the hero, AVIF and WebP ahead of the JPG, described by its alt', async () => {
    const html = await ssr(COVER_SLUG, { extra: { image_url: STOCK } })

    const [img] = tagsWith(html, 'template-hero-cover')
    expect(img).toBeDefined()
    expect(attribute(img!, 'src')).toBe(`${cover(COVER_SLUG, 'cover')}.jpg`)
    expect(attribute(img!, 'srcset')).toBe(srcset(COVER_SLUG, 'jpg'))
    expect(attribute(img!, 'sizes')).toBe(TEMPLATE_COVER_HERO_SIZES)
    expect(attribute(img!, 'alt')).toBe(COVER_ALT)
    expect([attribute(img!, 'width'), attribute(img!, 'height')]).toEqual(['1280', '720'])
    expect([attribute(img!, 'fetchpriority'), attribute(img!, 'loading')]).toEqual(['high', 'eager'])

    const sources = heroPicture(html).match(/<source[^>]*>/g) || []
    expect(sources.map(tag => [attribute(tag, 'type'), attribute(tag, 'srcset'), attribute(tag, 'sizes')])).toEqual([
      ['image/avif', srcset(COVER_SLUG, 'avif'), TEMPLATE_COVER_HERO_SIZES],
      ['image/webp', srcset(COVER_SLUG, 'webp'), TEMPLATE_COVER_HERO_SIZES],
    ])
    expect(html).not.toContain(STOCK)
    // The page says the cover was generated (plan item #6), in its
    // "how this page was made" note.
    const note = html.match(/<p[^>]*data-testid="content-provenance-note"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? ''
    expect(note.replace(/<!--[\s\S]*?-->|<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
      .toBe('תומר גל, שותף מייסד ו-CTO ב-Formy, כתב את העמוד, וכלי AI עזרו בטיוטה ובמחקר. הוא ערך ואישר אותו. התמונה בראש העמוד נוצרה ב-AI. איך אנחנו כותבים ומאשרים תוכן')
  })

  it('preloads exactly the AVIF candidates the hero picture offers', async () => {
    await ssr(COVER_SLUG, { extra: { image_url: STOCK } })
    expect(heroPreloads()).toEqual([{
      key: 'template-hero-image',
      rel: 'preload',
      as: 'image',
      href: `${cover(COVER_SLUG, 'cover')}.avif`,
      imagesrcset: srcset(COVER_SLUG, 'avif'),
      imagesizes: TEMPLATE_COVER_HERO_SIZES,
      type: 'image/avif',
      fetchpriority: 'high',
    }])
  })

  it('shares its 1200×630 crop, described by the alt', async () => {
    await ssr(COVER_SLUG, { extra: { image_url: STOCK } })
    expect(seoMeta()).toMatchObject({ ogImage: `${cover(COVER_SLUG, 'og')}.jpg`, ogImageWidth: 1200, ogImageHeight: 630, ogImageAlt: COVER_ALT })
  })

  // useOpnSeoMeta places each key where its caller put it, and the head's
  // meta tags follow that order, so a page without a cover must pass the
  // keys every template page passed before covers, in the same order.
  it('passes the share card\'s size and alt only with a cover, so other pages keep their meta order', async () => {
    const before = ['title', 'description', 'keywords', 'canonical', 'ogImage', 'pageCard', 'ogType', 'robots', 'breadcrumbs']
    const keys = () => seoInputs().map(input => Object.keys(input))

    const withoutCover: Array<[string, Record<string, unknown>]> = [
      ['synthetic-template-without-extras', {}],
      [VIDEO_SLUG, {}],
      [BRANDED_COVER_SLUG, {}],
      [COVER_SLUG, { publicly_listed: false }],
    ]
    for (const [slug, extra] of withoutCover) {
      await ssr(slug, { extra: { image_url: STOCK, ...extra } })
      expect(keys(), slug).toEqual([before])
    }

    await ssr(COVER_SLUG, { extra: { image_url: STOCK } })
    expect(keys()).toEqual([[
      'title', 'description', 'keywords', 'canonical', 'ogImage', 'pageCard',
      'ogImageWidth', 'ogImageHeight', 'ogImageAlt',
      'ogType', 'robots', 'breadcrumbs',
    ]])
  })

  // With no form preview on the page, the cover is its primary image, and it
  // keeps its AI marking (plan item #6). Beside a preview it comes second
  // (test/unit/template-route-seo.test.ts).
  it('is the page\'s primary image while no form preview shows, and the template points at it', async () => {
    await ssr(COVER_SLUG, { extra: { image_url: STOCK } })
    const canonical = `${ORIGIN}/templates/${COVER_SLUG}`
    const nodes = jsonLdNodes()

    const webPage = nodes.find(node => node['@type'] === 'WebPage')
    expect(webPage?.primaryImageOfPage).toEqual({ '@id': `${canonical}#cover` })
    expect(webPage?.image).toEqual({
      '@type': 'ImageObject',
      '@id': `${canonical}#cover`,
      url: `${cover(COVER_SLUG, 'cover')}.jpg`,
      contentUrl: `${cover(COVER_SLUG, 'cover')}.jpg`,
      width: 1280,
      height: 720,
      caption: COVER_ALT,
      // A cover is a generated still (plan item #6): its files carry the
      // same IPTC code, and the page's provenance note says it in words.
      digitalSourceType: 'https://schema.org/TrainedAlgorithmicMediaDigitalSource',
    })
    const creativeWork = nodes.find(node => node['@id'] === `${canonical}#template`)
    expect(creativeWork?.image).toEqual({ '@id': `${canonical}#cover` })
    expect(JSON.stringify(nodes)).not.toContain(STOCK)
    expect(JSON.stringify(nodes)).not.toContain('#primaryimage')

    const ids = nodes.map(node => node['@id']).filter(Boolean)
    expect(new Set(ids).size).toBe(ids.length)
    expect(findDanglingIdReferences(fullGraph())).toEqual([])
  })

  it('gives way to a hero video, stays the share card, and leaves the markup while the hero does not show it', async () => {
    const html = await ssr(COVER_HERO_VIDEO_SLUG, { extra: { image_url: STOCK } })
    expect(tagsWith(html, 'template-hero-cover')).toEqual([])
    // The top of the page is the video, which says how it was made itself.
    expect(html).not.toContain('התמונה בראש העמוד נוצרה ב-AI.')
    expect(html).toContain('data-testid="template-video-ai-disclosure"')
    expect(html).toContain('data-placement="hero"')
    expect(heroPreloads()).toEqual([
      { key: 'template-hero-image', rel: 'preload', as: 'image', href: `${MEDIA_BASE}${COVER_HERO_VIDEO_SLUG}.a1b2c3d4.avif`, type: 'image/avif', fetchpriority: 'high' },
    ])
    expect(seoMeta().ogImage).toBe(`${cover(COVER_HERO_VIDEO_SLUG, 'og')}.jpg`)
    const nodes = jsonLdNodes()
    expect(nodes.find(node => node['@type'] === 'WebPage')).not.toHaveProperty('primaryImageOfPage')
    expect(JSON.stringify(nodes)).not.toContain(cover(COVER_HERO_VIDEO_SLUG, 'cover'))
    expect(JSON.stringify(nodes)).not.toContain(STOCK)
    // The video's own thumbnails stay its poster.
    const video = nodes.find(node => node['@type'] === 'VideoObject')
    expect(video?.thumbnailUrl?.[0]).toBe(`${MEDIA_BASE}${COVER_HERO_VIDEO_SLUG}.a1b2c3d4.jpg`)
  })

  it('leaves a government form its own share card', async () => {
    const html = await ssr(BRANDED_COVER_SLUG, { extra: { image_url: STOCK } })
    expect(attribute(tagsWith(html, 'template-hero-cover')[0]!, 'src')).toBe(`${cover(BRANDED_COVER_SLUG, 'cover')}.jpg`)
    const branded = ogCardForTemplateSlug(BRANDED_COVER_SLUG)
    expect(branded).toBeTruthy()
    const meta = seoMeta()
    expect(meta.ogImage).toBe(branded)
    expect(meta.ogImageWidth).toBeUndefined()
    expect(meta.ogImageHeight).toBeUndefined()
    expect(meta.ogImageAlt).toBeUndefined()
    const webPage = jsonLdNodes().find(node => node['@type'] === 'WebPage')
    expect(webPage?.primaryImageOfPage).toEqual({ '@id': `${ORIGIN}/templates/${BRANDED_COVER_SLUG}#cover` })
    expect(webPage?.image?.caption).toBe(COVER_ALT)
  })

  it('shows a draft revision without the cover, and never the stock photo the API holds', async () => {
    const html = await ssr(COVER_SLUG, { extra: { image_url: STOCK, publicly_listed: false } })
    expect(tagsWith(html, 'template-hero-cover')).toEqual([])
    expect(html).not.toContain(STOCK)
    expect(heroPreloads()).toEqual([])
    // No image of its own, so useOpnSeoMeta shares the site's default card.
    expect(seoMeta().ogImage).toBeNull()
    expect(JSON.stringify(jsonLdNodes())).not.toContain('#cover')
    expect(JSON.stringify(jsonLdNodes())).not.toContain(STOCK)
  })

  it('ignores a cover file it cannot use, and never shows or shares the stock photo instead', async () => {
    const html = await ssr(UNUSABLE_COVER_SLUG, { extra: { image_url: STOCK } })
    expect(html).not.toContain('c0ffee12')
    expect(html).not.toContain(STOCK)
    expect(heroPreloads()).toEqual([])
    expect(seoMeta().ogImage).toBeNull()
    expect(JSON.stringify(jsonLdNodes())).not.toContain('c0ffee12')
    expect(JSON.stringify(jsonLdNodes())).not.toContain(STOCK)
  })
})

describe('related templates', () => {
  const related = ['synthetic-related-one', 'synthetic-related-two', 'synthetic-related-missing']

  it('render on the server as links, in the order the template lists them', async () => {
    cardResponse = () => ({
      complete: true,
      cards: [
        { slug: 'synthetic-related-two', name: 'Related two', short_description: 'Second related', image_url: 'https://cdn.example.test/two.png' },
        { slug: 'synthetic-related-one', name: 'Related one', short_description: 'First related' },
      ],
    })
    const html = await ssr(RELATED_SLUG, { extra: { related_templates: [...related, RELATED_SLUG] } })

    expect(cardRequests).toEqual(['synthetic-related-one,synthetic-related-two,synthetic-related-missing'])
    const one = html.indexOf('href="/templates/synthetic-related-one"')
    const two = html.indexOf('href="/templates/synthetic-related-two"')
    expect(one).toBeGreaterThan(-1)
    expect(two).toBeGreaterThan(one)
    expect(html).not.toContain('href="/templates/synthetic-related-missing"')
    expect(html).not.toContain(`href="/templates/${RELATED_SLUG}"`)
    expect(html).toContain('templates_page.related_templates')

    // The browser receives exactly these cards, final and in the template's
    // order, and hydrates without asking again.
    const state = useNuxtApp().payload.state[`$stemplate-related-cards:${RELATED_SLUG}`]
    expect(state).toMatchObject({ query: related.join(','), complete: true })
    expect(state.cards.map((card: { slug: string }) => card.slug)).toEqual(['synthetic-related-one', 'synthetic-related-two'])
  })

  it('shows each related template\'s form, and never its catalog photo', async () => {
    cardResponse = () => ({
      complete: true,
      cards: [
        { slug: 'synthetic-related-one', name: 'Related one', short_description: 'First related' },
        { slug: 'synthetic-related-two', name: 'Related two', short_description: 'Second related', image_url: 'https://cdn.example.test/two.png' },
      ],
    })
    thumbResponse = () => ({ complete: true, thumbs: { 'synthetic-related-one': THUMB } })
    const html = await ssr(RELATED_SLUG, { extra: { related_templates: related } })

    const thumbs = tagsWith(html, 'template-card-thumb')
    expect(thumbs).toHaveLength(1)
    expect(attribute(thumbs[0], 'src')).toMatch(/\/img\/figures\/templates\/synthetic-related-one-phone-780\.d4d4d4d4d4d4\.webp$/)
    // Empty, which the server writes as a bare alt: the card's link reads the name.
    expect(thumbs[0]).toMatch(/\salt(?:="")?(?=[\s>/])/)
    expect(attribute(thumbs[0], 'loading')).toBe('lazy')
    expect(html).not.toContain('https://cdn.example.test/two.png')
    expect(thumbRequests).toBe(1)
    expect(Object.keys(useNuxtApp().payload.state[`$stemplate-thumbs:related:${RELATED_SLUG}`].thumbs)).toEqual(['synthetic-related-one'])
  })

  it('leave the section out, and fetch nothing, for a template without related templates', async () => {
    const html = await ssr(RELATED_SLUG)
    expect(cardRequests).toEqual([])
    expect(thumbRequests).toBe(0)
    expect(html).not.toContain('templates_page.related_templates')
    expect(useNuxtApp().payload.state[`$stemplate-related-cards:${RELATED_SLUG}`]).toBeUndefined()
  })

  it('render the rest of the page when the catalog is unavailable', async () => {
    cardResponse = () => {
      throw new Error('catalog down')
    }
    const html = await ssr(RELATED_SLUG, { extra: { related_templates: related } })
    expect(html).toContain(PREVIEW)
    expect(html).not.toContain('templates_page.related_templates')
    expect(useNuxtApp().payload.state[`$stemplate-related-cards:${RELATED_SLUG}`]).toMatchObject({ complete: false, cards: [] })
  })
})

// The figures inside a template page's text (docs/seo/images/README.md,
// "Figures inside template pages"): each where its record puts it, just past
// the paragraph it names or at the end of its section, lazily and at the size
// it was made at; the WebPage names each one it shows, after the form's
// preview, by the very file its image element loads; and a capture of the
// form leaves with the phone figure once the page's form is no longer the
// form it pictures.
describe('a template page with figures inside its text', () => {
  const SLUG = 'synthetic-template-with-figures'
  const CANONICAL = `${ORIGIN}/templates/${SLUG}`
  const DESCRIPTION = [
    '<h2 id="what">מה התבנית עושה</h2>',
    '<p>פסקה ראשונה, עם המשפט שהצילום בא אחריו.</p>',
    '<p>פסקה שנייה.</p>',
    '<h2 id="how">איך זה עובד</h2>',
    '<p>פסקה שלישית.</p>',
  ].join('')
  const files = (id: string, width: number, height: number) => [width, width * 2].flatMap(size => [
    { src: `/img/figures/templates/${SLUG}-${id}-${size}.aaaaaaaaaaaa.avif`, type: 'image/avif', width: size, height: size / width * height, bytes: 9000 },
    { src: `/img/figures/templates/${SLUG}-${id}-${size}.bbbbbbbbbbbb.webp`, type: 'image/webp', width: size, height: size / width * height, bytes: 12000 },
  ])
  const capture = {
    id: 'employer-phone', kind: 'capture', source: 'synthetic-scene', section: 'מה התבנית עושה',
    after: 'המשפט שהצילום בא אחריו', alt: 'טופס לדוגמה בטלפון', caption: 'צילום מסך לדוגמה.',
    width: 640, height: 900, sourceType: 'screenCapture', files: files('employer-phone', 320, 450),
  }
  const diagram = {
    id: 'claim-flow', kind: 'diagram', section: 'איך זה עובד', alt: 'תרשים לדוגמה', caption: 'תרשים לדוגמה.',
    width: 800, height: 600, sourceType: 'digitalCreation', files: files('claim-flow', 400, 300),
  }
  const lost = { ...diagram, id: 'lost-figure', section: 'כותרת שאין בדף' }
  const phone = {
    id: 'phone', alt: 'התבנית בטלפון', caption: 'כך נראית התבנית בטלפון.', width: 780, height: 1688,
    sourceType: 'screenCapture', files: files('phone', 390, 844),
  }

  function seed(figures: unknown[], structure = makeTemplate(SLUG).structure) {
    useState(`page-images:${pageImageKey(`/templates/${SLUG}`)}`).value = {
      schema: 1, path: `/templates/${SLUG}`, inputs: { page: templateRenderHash(structure) }, figures,
    }
  }
  const render = async (figures: unknown[], structure?: object) => {
    seed(figures, structure)
    const html = await ssr(SLUG, { extra: { description: DESCRIPTION } })
    return { html, document: new DOMParser().parseFromString(html, 'text/html') }
  }
  const webPage = () => jsonLdNodes().find(node => node['@type'] === 'WebPage')
  const shownSrc = (document: Document, id: string) => document.querySelector(`figure[data-page-figure="${id}"] img`)?.getAttribute('src')

  it('shows each figure where its record puts it, and every word of the text once', async () => {
    const { document } = await render([phone, capture, diagram, lost])
    const shot = document.querySelector('figure[data-page-figure="employer-phone"]')!
    expect(shot.previousElementSibling?.lastElementChild?.textContent).toContain('המשפט שהצילום בא אחריו')
    expect(shot.nextElementSibling?.classList.contains('template-description')).toBe(true)
    expect(shot.nextElementSibling?.firstElementChild?.textContent).toBe('פסקה שנייה.')
    const drawn = document.querySelector('figure[data-page-figure="claim-flow"]')!
    expect(drawn.previousElementSibling?.lastElementChild?.textContent).toBe('פסקה שלישית.')
    expect(drawn.nextElementSibling).toBeNull()
    expect(document.querySelector('figure[data-page-figure="lost-figure"]')).toBeNull()
    const pieces = [...document.querySelectorAll('.template-description')]
    expect(pieces).toHaveLength(2)
    expect(pieces.map(piece => piece.innerHTML).join('')).toBe(DESCRIPTION)
    expect(document.querySelector('figure[data-page-figure="phone"]')).not.toBeNull()
  })

  it('loads them lazily, at the width each was made at', async () => {
    const { document } = await render([phone, capture, diagram])
    const shot = document.querySelector('figure[data-page-figure="employer-phone"]')!
    const img = shot.querySelector('img')!
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(img.hasAttribute('fetchpriority')).toBe(false)
    expect(img.getAttribute('alt')).toBe(capture.alt)
    expect(img.getAttribute('width')).toBe('640')
    expect(img.getAttribute('height')).toBe('900')
    expect(img.getAttribute('sizes')).toBe('(min-width: 354px) 320px, calc(100vw - 34px)')
    expect(shot.querySelector('source[type="image/avif"]')?.getAttribute('sizes')).toBe('(min-width: 354px) 320px, calc(100vw - 34px)')
    expect(shot.getAttribute('style')?.replace(/\s/g, '')).toContain('max-width:322px')
    expect(shot.querySelector('figcaption')?.textContent).toContain(capture.caption)
    const drawn = document.querySelector('figure[data-page-figure="claim-flow"] img')!
    expect(drawn.getAttribute('loading')).toBe('lazy')
    expect(drawn.getAttribute('sizes')).toBe('(min-width: 432px) 400px, calc(100vw - 32px)')
  })

  it('names each figure it shows in the WebPage, after the form\'s preview, by the file it loads', async () => {
    const { document } = await render([phone, capture, diagram, lost])
    const page = webPage()!
    expect(page.primaryImageOfPage).toEqual({ '@id': `${CANONICAL}#form-preview` })
    expect(page.image.map((image: JsonLdNode) => image['@id'])).toEqual([
      `${CANONICAL}#form-preview`, `${CANONICAL}#figure-employer-phone`, `${CANONICAL}#figure-claim-flow`,
    ])
    for (const id of ['employer-phone', 'claim-flow']) {
      const node = page.image.find((image: JsonLdNode) => image['@id'] === `${CANONICAL}#figure-${id}`)
      expect(node.contentUrl).toBe(new URL(shownSrc(document, id)!, ORIGIN).href)
    }
    const work = jsonLdNodes().find(node => node['@id'] === `${CANONICAL}#template`)
    expect(JSON.stringify(work ?? {})).not.toContain('#figure-')
    expect(findDanglingIdReferences(fullGraph())).toEqual([])
  })

  it('leaves a capture out, in the page and in its markup, once the form is not the one it pictures', async () => {
    const changed = { ...makeTemplate(SLUG).structure, properties: [{ id: 'other', name: 'Other', type: 'text' }] }
    const { document } = await render([phone, capture, diagram], changed)
    expect(document.querySelector('figure[data-page-figure="phone"]')).toBeNull()
    expect(document.querySelector('figure[data-page-figure="employer-phone"]')).toBeNull()
    expect(document.querySelector('figure[data-page-figure="claim-flow"]')).not.toBeNull()
    const page = webPage()!
    expect(page).not.toHaveProperty('primaryImageOfPage')
    expect(page.image['@id']).toBe(`${CANONICAL}#figure-claim-flow`)
  })

  it('renders the text whole, as it always has, while no figure shows inside it', async () => {
    const { document } = await render([phone, lost])
    const pieces = [...document.querySelectorAll('.template-description')]
    expect(pieces).toHaveLength(1)
    expect(pieces[0].innerHTML).toBe(DESCRIPTION)
    expect(webPage()!.image['@id']).toBe(`${CANONICAL}#form-preview`)
  })
})

// The "how this page was made" note says Tomer Gal wrote the page. That is
// true for Formy's own and official templates, and false for a template a
// user wrote or a draft, which get no note (pages/templates/[slug].vue).
describe('the provenance note on a template page', () => {
  const PLAIN_SLUG = 'synthetic-template-provenance'
  const hasNote = (html: string) => tagsWith(html, 'content-provenance-note').length === 1

  it('shows on a Formy-owned template, even one with a creator', async () => {
    expect(hasNote(await ssr(PLAIN_SLUG, { extra: { creator_id: 99, provenance: { origin: 'formy' } } }))).toBe(true)
  })

  it('shows on an official template', async () => {
    expect(hasNote(await ssr(PLAIN_SLUG))).toBe(true)
  })

  it('does not show on a public template a user wrote', async () => {
    const html = await ssr(PLAIN_SLUG, { extra: { creator_id: 99, publicly_listed: true } })
    expect(html).toContain('Synthetic body.')
    expect(hasNote(html)).toBe(false)
  })

  it('does not show on a draft', async () => {
    const html = await ssr(PLAIN_SLUG, { extra: { publicly_listed: false } })
    expect(html).toContain('Synthetic body.')
    expect(hasNote(html)).toBe(false)
  })
})
