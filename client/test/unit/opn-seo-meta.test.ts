import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { compileScript, parse } from '@vue/compiler-sfc'
import { computed, createSSRApp, h, ref, unref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { useHead, useSeoMeta } from '@unhead/vue'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { JSDOM } from 'jsdom'
import { useOpnSeoMeta } from '../../composables/useOpnSeoMeta.js'
import { getCrawlableNoindexRobots } from '../../lib/seo/indexability-contract.js'

const { shouldRedirect } = vi.hoisted(() => ({ shouldRedirect: vi.fn(() => false) }))
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect }),
}))
const { pageCard } = vi.hoisted(() => ({ pageCard: { value: null as null | Record<string, unknown> } }))
vi.mock('~/composables/usePageCard', () => ({
  usePageCard: () => pageCard,
}))

const PREVIEW_ROBOTS = 'max-image-preview:large, max-snippet:-1, max-video-preview:-1'

const ORIGIN = 'https://formy.co.il'
let config: {
  public: {
    appUrl: string
    appName: string
    seo: Record<string, unknown>
  }
}
let route: { path: string }
const windows: JSDOM['window'][] = []

function entryPageMeta(
  path: string,
  file = `../../pages${path}.vue`,
  { isServerErrorResponse = ref(true) } = {},
) {
  const { descriptor } = parse(readFileSync(new URL(file, import.meta.url), 'utf8'), { filename: file })
  const script = descriptor.scriptSetup
  if (!script) throw new Error(`Missing script setup in ${file}`)
  const statements = compileScript(descriptor, { id: file }).scriptSetupAst || []
  const declaration = statements.find(node => node.type === 'ExpressionStatement'
    && node.expression.type === 'CallExpression'
    && node.expression.callee.type === 'Identifier'
    && node.expression.callee.name === 'useOpnSeoMeta')
  if (!declaration || declaration.start == null || declaration.end == null) {
    throw new Error(`Missing page metadata declaration in ${file}`)
  }

  // Execute the real SEO declaration without booting unrelated auth/editor services.
  const capture = vi.fn<(meta: Parameters<typeof useOpnSeoMeta>[0]) => void>()
  new Function('useOpnSeoMeta', 'getCrawlableNoindexRobots', 't', 'errorTitle', 'isServerErrorResponse',
    script.content.slice(declaration.start, declaration.end),
  )(capture, getCrawlableNoindexRobots, (key: string) => key, ref('Page unavailable'), isServerErrorResponse)
  expect(capture).toHaveBeenCalledOnce()
  return capture.mock.calls[0][0]
}

async function renderMeta(...entries: Parameters<typeof useOpnSeoMeta>[0][]) {
  const head = createHead()
  const app = createSSRApp({
    setup() {
      for (const entry of entries) useOpnSeoMeta(entry)
      return () => h('main', 'Page content')
    },
  })
  app.use(head)
  await renderToString(app)
  const { headTags } = await renderSSRHead(head)
  const dom = new JSDOM(`<!doctype html><html><head>${headTags}</head><body></body></html>`)
  windows.push(dom.window)
  const document = dom.window.document
  return {
    document,
    meta: (name: string) => document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content'),
  }
}

beforeEach(() => {
  config = {
    public: {
      appUrl: ORIGIN,
      appName: 'Formy',
      seo: {
        defaultLocale: 'he_IL',
        defaultOgImage: '/img/social-preview.jpg',
        ogImageWidth: 1200,
        ogImageHeight: 630,
      },
    },
  }
  route = { path: '/pricing' }
  pageCard.value = null
  shouldRedirect.mockReturnValue(false)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('unref', unref)
  vi.stubGlobal('useHead', useHead)
  vi.stubGlobal('useSeoMeta', useSeoMeta)
  vi.stubGlobal('useRuntimeConfig', () => config)
  vi.stubGlobal('useRoute', () => route)
})

afterEach(() => {
  for (const window of windows.splice(0)) window.close()
  vi.unstubAllGlobals()
})

describe('rendered shared SEO metadata', () => {
  it.each(['/', '/blog/rental-agreement-guide', '/missing-page'])(
    'keeps the real error page noindexed without claiming %s as a canonical',
    async (path) => {
      route.path = path
      const { document, meta } = await renderMeta(entryPageMeta(path, '../../error.vue'))
      expect(meta('robots')).toBe('noindex, nofollow')
      expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(0)
      expect(document.querySelectorAll('link[rel="alternate"]')).toHaveLength(0)
      expect(meta('og:url')).toBeUndefined()
    },
  )

  // A crawler's renderer that fails to load a chunk, hydrate, or fetch lands
  // on the same component for a page the server answered 200. Only the server's
  // own error responses may keep a page out of the index.
  it.each(['/templates/customer-complaint-form-template', '/features/conversion-tracking', '/'])(
    'does not noindex or canonicalize %s when the error happened in the browser',
    async (path) => {
      route.path = path
      const { document, meta } = await renderMeta(entryPageMeta(path, '../../error.vue', {
        isServerErrorResponse: ref(false),
      }))
      expect(meta('robots')).toBe(PREVIEW_ROBOTS)
      expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(0)
      expect(document.querySelectorAll('link[rel="alternate"]')).toHaveLength(0)
      expect(meta('og:url')).toBeUndefined()
    },
  )

  it.each([
    ['/register', 'noindex, follow'],
    ['/login', 'noindex, follow'],
    ['/report-abuse', 'noindex, nofollow'],
    ['/report-content', 'noindex, nofollow'],
    ['/forms/create/guest', 'noindex, nofollow'],
  ])('renders the actual %s page declaration as noindex without language alternates', async (path, robots) => {
    route.path = `${path}/`
    const { document, meta } = await renderMeta(
      { title: 'Default', canonical: false },
      entryPageMeta(path),
    )
    expect(meta('robots')).toBe(robots)
    expect(document.querySelectorAll('link[rel="alternate"]')).toHaveLength(0)
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${ORIGIN}${path}`)
  })

  it('renders a single canonical and complete default social metadata', async () => {
    const { document, meta } = await renderMeta({ title: 'Pricing', description: 'Compare plans.' })
    expect(document.title).toBe('Pricing')
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${ORIGIN}/pricing`)
    expect(meta('description')).toBe('Compare plans.')
    expect(meta('og:title')).toBe('Pricing')
    expect(meta('twitter:title')).toBe('Pricing')
    expect(meta('og:description')).toBe('Compare plans.')
    expect(meta('twitter:description')).toBe('Compare plans.')
    expect(meta('og:image')).toBe(`${ORIGIN}/img/social-preview.jpg`)
    expect(meta('twitter:image')).toBe(`${ORIGIN}/img/social-preview.jpg`)
    expect(meta('og:image:width')).toBe('1200')
    expect(meta('og:image:height')).toBe('630')
    expect(meta('og:image:type')).toBe('image/jpeg')
  })

  it('absolutizes caller-provided reactive social URLs instead of overwriting them', async () => {
    const { meta } = await renderMeta({
      title: 'Article',
      ogImage: ref('/img/article.png'),
      twitterImage: () => '/img/twitter.jpg',
      ogUrl: computed(() => '/blog/article'),
    })
    expect(meta('og:image')).toBe(`${ORIGIN}/img/article.png`)
    expect(meta('twitter:image')).toBe(`${ORIGIN}/img/twitter.jpg`)
    expect(meta('og:url')).toBe(`${ORIGIN}/blog/article`)
    expect(meta('og:image:type')).toBe('image/png')
  })

  it('resolves protocol-relative image URLs using the site protocol', async () => {
    const { meta } = await renderMeta({ ogImage: '//cdn.example.test/share.jpg' })
    expect(meta('og:image')).toBe('https://cdn.example.test/share.jpg')
    expect(meta('twitter:image')).toBe('https://cdn.example.test/share.jpg')
  })

  it('does not leak canonical options into a nonstandard meta tag', async () => {
    const { document, meta } = await renderMeta({ canonical: '/features/ai-form-builder' })
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${ORIGIN}/features/ai-form-builder`)
    expect(meta('canonical')).toBeUndefined()
  })

  it('keeps an explicit noindex authoritative over an optimistic robots override', async () => {
    const { document, meta } = await renderMeta({ noindex: ref(true), robots: 'index, follow' })
    expect(meta('robots')).toBe('noindex, nofollow')
    expect(document.querySelectorAll('link[rel="alternate"]')).toHaveLength(0)
  })

  it('treats the robots none directive as noindex when publishing alternates', async () => {
    const { document, meta } = await renderMeta({ robots: 'none' })
    expect(meta('robots')).toBe('none')
    expect(document.querySelectorAll('link[rel="alternate"]')).toHaveLength(0)
  })

  it('uses the page locale for alternates instead of falsely advertising Hebrew forms', async () => {
    const { document, meta } = await renderMeta({ title: 'Contact', ogLocale: 'en_US' })
    expect(meta('og:locale')).toBe('en_US')
    expect(document.querySelector('link[hreflang="en-US"]')?.getAttribute('href')).toBe(`${ORIGIN}/pricing`)
    expect(document.querySelector('link[hreflang="he-IL"]')).toBeNull()
  })

  it('allows app defaults without publishing inherited canonical or alternate links', async () => {
    const { document, meta } = await renderMeta(
      { title: 'Default', canonical: false },
      { title: 'Private page', noindex: true },
    )
    expect(document.title).toBe('Private page')
    expect(meta('robots')).toBe('noindex, nofollow')
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.querySelectorAll('link[rel="alternate"]')).toHaveLength(0)
  })

  it('clears inherited default image dimensions for a custom image', async () => {
    const { meta } = await renderMeta(
      { title: 'Default', canonical: false },
      { title: 'Custom form', ogImage: '/img/custom-square.png' },
    )
    expect(meta('og:image')).toBe(`${ORIGIN}/img/custom-square.png`)
    expect(meta('og:image:width')).toBeUndefined()
    expect(meta('og:image:height')).toBeUndefined()
  })

  it('retains explicit dimensions for a caller image', async () => {
    const { meta } = await renderMeta({
      ogImage: '/img/custom-square.png',
      ogImageWidth: 512,
      ogImageHeight: 512,
    })
    expect(meta('og:image:width')).toBe('512')
    expect(meta('og:image:height')).toBe('512')
  })

  it('serializes structured data without letting content close its script element', async () => {
    const name = 'Example </script><h1>not markup</h1>'
    const { document } = await renderMeta({
      title: name,
      breadcrumbs: [{ name: 'Home', url: '/' }, { name }],
      extraJsonLd: { '@type': 'WebPage', name },
    })
    const scripts = [...document.querySelectorAll('script[type="application/ld+json"]')]
    expect(scripts).toHaveLength(2)
    expect(document.querySelector('h1')).toBeNull()
    expect(JSON.parse(scripts[0].textContent || '').itemListElement[1].name).toBe(name)
    expect(JSON.parse(scripts[1].textContent || '').name).toBe(name)
  })
})

describe('preview directives in the robots meta', () => {
  it('lets Google show a large image, a full snippet and any video preview of an indexable page', async () => {
    const { meta } = await renderMeta({ title: 'Pricing' })
    expect(meta('robots')).toBe(PREVIEW_ROBOTS)
  })

  it('adds them to the robots value the page sets', async () => {
    const { meta } = await renderMeta({ robots: 'index, follow' })
    expect(meta('robots')).toBe(`index, follow, ${PREVIEW_ROBOTS}`)
  })

  it('never loosens a preview limit the page sets', async () => {
    const { meta } = await renderMeta({ robots: 'max-snippet:120, noimageindex' })
    expect(meta('robots')).toBe('max-snippet:120, noimageindex, max-video-preview:-1')
  })

  it('sends a function robots value through the same rule', async () => {
    const { meta } = await renderMeta({ robots: () => null })
    expect(meta('robots')).toBe(PREVIEW_ROBOTS)
  })

  it.each([
    ['a noindex page', '/pricing', { noindex: true }, 'noindex, nofollow'],
    ['a page that says noindex itself', '/templates', { robots: 'noindex, follow' }, 'noindex, follow'],
    ['a page outside the indexable routes', '/login', {}, undefined],
    ['a public form', '/forms/contact-us', {}, undefined],
  ])('never adds them to %s', async (_label, path, entry, robots) => {
    route.path = path
    const { meta } = await renderMeta(entry)
    expect(meta('robots')).toBe(robots)
  })

  it.each(['https://staging.formy.co.il', 'http://localhost:3000'])(
    'leaves a non-production deployment (%s) to its own noindex',
    async (appUrl) => {
      config.public.appUrl = appUrl
      const { meta } = await renderMeta(
        { title: 'Default', canonical: false, robots: 'noindex, nofollow' },
        { title: 'Pricing' },
      )
      expect(meta('robots')).toBe('noindex, nofollow')
    },
  )
})

describe('a page share card', () => {
  const card = {
    src: '/img/og/templates/job-application-form-template.0123456789ab.jpg',
    width: 1200,
    height: 630,
    type: 'image/jpeg',
    alt: 'טופס מועמדות לעבודה, כפי שהוא נראה בטלפון',
  }

  it('is the og:image and twitter:image of its page, with its own size, type and alt text', async () => {
    pageCard.value = card
    const { meta } = await renderMeta({
      title: 'Job application',
      ogImage: '/img/templates/photo.jpg',
      twitterImage: '/img/templates/photo-twitter.jpg',
      ogImageAlt: 'A stock photo',
    })
    expect(meta('og:image')).toBe(`${ORIGIN}${card.src}`)
    expect(meta('twitter:image')).toBe(`${ORIGIN}${card.src}`)
    expect(meta('og:image:width')).toBe('1200')
    expect(meta('og:image:height')).toBe('630')
    expect(meta('og:image:type')).toBe('image/jpeg')
    expect(meta('og:image:alt')).toBe(card.alt)
    expect(meta('twitter:image:alt')).toBe(card.alt)
  })

  it('gives way to the caller image when the page passes pageCard: false', async () => {
    pageCard.value = card
    const { meta } = await renderMeta({ ogImage: '/img/templates/photo.png', pageCard: () => false })
    expect(meta('og:image')).toBe(`${ORIGIN}/img/templates/photo.png`)
    expect(meta('og:image:type')).toBe('image/png')
    expect(meta('pageCard')).toBeUndefined()
  })
})
