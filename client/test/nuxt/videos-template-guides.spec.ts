import { beforeAll, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import VideosPage from '../../pages/videos/index.vue'
import { howToVideos } from '../../data/seo/how-to-videos'
import { durationLabel } from '../../lib/video/media-time.js'
import { templateVideoGuidesFromFiles } from '../../../scripts/template-videos/llms-guides.mjs'

// /videos lists every template tutorial under "מדריכי וידאו לתבניות": a card
// per video that links to the player on its template's page, the video's one
// watch page. The page describes no template video itself.

const MEDIA_BASE = 'https://assets.formy.co.il/media/templates/'

mockNuxtImport('useRoute', () => () => ({ path: '/videos', params: {}, query: {} }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  app: { cdnURL: '' },
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' }, templateMedia: { baseUrl: MEDIA_BASE } },
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<string | { path: string }>, default: '' } },
  setup: (props, { slots }) => () => h('a', { href: typeof props.to === 'string' ? props.to : props.to.path }, slots.default?.()),
})

async function renderPage() {
  const head = createHead()
  const html = await renderToString(VideosPage, { global: { stubs: { NuxtLink: LinkStub }, plugins: [head] } })
  const body = new DOMParser().parseFromString(html, 'text/html')
  const { headTags } = await renderSSRHead(head)
  const metadata = new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html')
  const schemas = [...metadata.querySelectorAll('script[type="application/ld+json"]')]
    .map(script => JSON.parse(script.textContent || '{}'))
  return { body, schemas }
}

const guides = templateVideoGuidesFromFiles()
const allGuides = guides.groups.flatMap(group => group.guides)

describe('/videos, the template video guides', () => {
  // One render serves every case: the page is the same each time.
  let body: Document
  let schemas: Awaited<ReturnType<typeof renderPage>>['schemas']
  beforeAll(async () => {
    ({ body, schemas } = await renderPage())
  }, 60_000)

  it('shows every template video as a card that links to its player', () => {
    const section = body.querySelector('section#template-video-guides')!

    expect(section.getAttribute('aria-labelledby')).toBe('template-video-guides-heading')
    expect(section.querySelector('h2')?.textContent?.trim()).toBe('מדריכי וידאו לתבניות')
    expect([...section.querySelectorAll('h3')].map(node => node.textContent?.trim()))
      .toEqual(guides.groups.map(group => group.title))
    expect([...section.querySelectorAll('[data-testid^="template-video-group-"] > div a')].map(link => link.getAttribute('href')))
      .toEqual(guides.groups.map(group => group.hub.path))

    const cards = [...section.querySelectorAll('li')]
    expect(cards.map(card => card.querySelector('h4 a')?.getAttribute('href')))
      .toEqual(allGuides.map(guide => `/templates/${guide.slug}#template-video`))
    // One link per card: the poster and the title are one target.
    expect(cards.every(card => card.querySelectorAll('a').length === 1)).toBe(true)

    // The link reads as the whole title and the video's length.
    expect(cards.map(card => card.querySelector('h4 a')?.textContent?.replace(/\s+/g, ' ').trim()))
      .toEqual(allGuides.map(guide => `${guide.lead}${guide.rest ? `: ${guide.rest}` : ''}, באורך ${durationLabel(guide.duration)}`))
  })

  it('loads each poster lazily, in the smallest format the browser takes, in a box it keeps', () => {
    const card = body.querySelector('section#template-video-guides li')!
    const [guide] = allGuides

    expect([...card.querySelectorAll('picture source')].map(source => [source.getAttribute('type'), source.getAttribute('srcset')])).toEqual([
      ['image/avif', `${MEDIA_BASE}${guide.poster.avif}`],
      ['image/webp', `${MEDIA_BASE}${guide.poster.webp}`],
    ])
    const image = card.querySelector('picture img')!
    expect(image.getAttribute('src')).toBe(`${MEDIA_BASE}${guide.poster.jpg}`)
    expect(image.getAttribute('alt')).toBe('')
    expect([image.getAttribute('loading'), image.getAttribute('width'), image.getAttribute('height')]).toEqual(['lazy', '1280', '720'])
    expect(image.className).toContain('aspect-video')
    expect(body.querySelectorAll('section#template-video-guides img[loading="lazy"]')).toHaveLength(allGuides.length)
  })

  it('adds no player and no VideoObject: the template page is the watch page', () => {
    expect(body.querySelector('section#template-video-guides video, section#template-video-guides iframe')).toBeNull()
    expect(JSON.stringify(schemas)).not.toContain('VideoObject')
  })

  it('lists the template pages after the how-to videos in its ItemList', () => {
    const hub = schemas.find(schema => schema['@type'] === 'CollectionPage')
    const items = hub.mainEntity.itemListElement

    expect(hub.mainEntity.numberOfItems).toBe(howToVideos.length + allGuides.length)
    expect(items.map((item: { position: number }) => item.position)).toEqual(items.map((_: unknown, index: number) => index + 1))
    expect(items.slice(0, howToVideos.length).map((item: { url: string }) => item.url))
      .toEqual(howToVideos.map(video => `https://formy.co.il${video.path}`))
    expect(items.slice(howToVideos.length)).toEqual(allGuides.map((guide, index) => ({
      '@type': 'ListItem',
      position: howToVideos.length + index + 1,
      url: `https://formy.co.il/templates/${guide.slug}`,
      name: guide.title,
    })))
  })

  it('points to the guides from the top of the page', () => {
    const link = body.querySelector('a[href="#template-video-guides"]')!
    expect(link.textContent?.trim()).toBe(`${allGuides.length} מדריכי וידאו לתבניות`)
  })
})
