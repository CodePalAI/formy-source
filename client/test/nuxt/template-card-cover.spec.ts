// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
// @ts-expect-error SFC imports do not carry TypeScript declarations.
import TemplateGalleryCard from '~/components/pages/templates/TemplateGalleryCard.vue'
// @ts-expect-error SFC imports do not carry TypeScript declarations.
import SingleTemplate from '~/components/pages/templates/SingleTemplate.vue'
import { TEMPLATE_COVER_BANNER_SIZES, TEMPLATE_COVER_CARD_SIZES } from '~/lib/templates/template-cover.js'
import { TEMPLATE_THUMB_SIZES, templateThumbPicture } from '~/lib/templates/template-thumbs.js'

// A template's cover (client/data/templates/covers/<slug>.json) on the cards
// that list it. Cards find the cover's version in template-cover-index.js;
// here a fixture index knows one synthetic template.

vi.mock('~/lib/templates/template-cover-index.js', () => ({
  templateCoverVersion: (slug: string) => (slug === 'synthetic-template-with-cover' ? 'c0ffee12' : null),
}))

enableAutoUnmount(afterEach)

const MEDIA_BASE = 'https://assets.formy.example/media/templates/'
const STOCK = '/img/templates/synthetic-stock.jpg'
const COVER = `${MEDIA_BASE}synthetic-template-with-cover`
const srcset = (format: string) => `${COVER}-cover-640.c0ffee12.${format} 640w, ${COVER}-cover.c0ffee12.${format} 1280w`
const covered = { slug: 'synthetic-template-with-cover', name: 'תבנית סינתטית', short_description: 'תיאור', image_url: STOCK, types: [], industries: [] }
const plain = { ...covered, slug: 'synthetic-template-without-cover' }
const global = {
  stubs: {
    UIcon: { template: '<i />' },
    NuxtLink: { props: ['to'], template: '<a><slot /></a>' },
    TemplateTags: { template: '<div />' },
  },
}

const config = useRuntimeConfig()
const media = config.public.templateMedia
beforeEach(() => { config.public.templateMedia = { ...media, baseUrl: MEDIA_BASE } })
afterEach(() => { config.public.templateMedia = media })

const sourcesOf = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('picture source')
  .map(source => [source.attributes('type'), source.attributes('srcset'), source.attributes('sizes')])

// What useTemplateThumbs() hands a card for a template without a cover: its
// page's phone figure (lib/templates/template-thumbs.js).
const FIGURES = 'https://assets.formy.example/br/img/figures/templates/'
const thumbFor = (slug: string) => templateThumbPicture(slug, [780, 1688, '390.a1a1a1a1a1a1.avif', '390.b2b2b2b2b2b2.webp', '780.c3c3c3c3c3c3.avif', '780.d4d4d4d4d4d4.webp'], {
  assetUrl: (src: string) => `https://assets.formy.example/br${src}`,
})
const FORM = `${FIGURES}synthetic-template-without-cover-phone`

describe('a template card', () => {
  it('shows the template\'s cover in place of its catalog image', () => {
    const card = mount(SingleTemplate, { props: { template: covered }, global })
    expect(card.get('[data-testid="template-card-cover"]').attributes()).toMatchObject({
      src: `${COVER}-cover.c0ffee12.jpg`,
      srcset: srcset('jpg'),
      sizes: TEMPLATE_COVER_CARD_SIZES,
      // The card's link already reads the template's name, so the cover is decorative.
      alt: '',
      width: '1280',
      height: '720',
      loading: 'lazy',
    })
    expect(sourcesOf(card)).toEqual([
      ['image/avif', srcset('avif'), TEMPLATE_COVER_CARD_SIZES],
      ['image/webp', srcset('webp'), TEMPLATE_COVER_CARD_SIZES],
    ])
    expect(card.html()).not.toContain(STOCK)
  })

  it('shows the placeholder when the cover does not load', async () => {
    const card = mount(SingleTemplate, { props: { template: covered }, global })
    await card.get('[data-testid="template-card-cover"]').trigger('error')
    expect(card.find('img').exists()).toBe(false)
  })

  it('shows the template\'s own form, from its top, when the template has no cover', () => {
    const card = mount(SingleTemplate, { props: { template: plain, thumb: thumbFor(plain.slug) }, global })
    const img = card.get('[data-testid="template-card-thumb"]')
    expect(img.attributes()).toMatchObject({
      src: `${FORM}-780.d4d4d4d4d4d4.webp`,
      srcset: `${FORM}-390.b2b2b2b2b2b2.webp 390w, ${FORM}-780.d4d4d4d4d4d4.webp 780w`,
      sizes: TEMPLATE_THUMB_SIZES,
      // The card's link already reads the template's name.
      alt: '',
      width: '780',
      height: '1688',
      loading: 'lazy',
      decoding: 'async',
    })
    // A phone screen is taller than the card: the frame keeps the top of the
    // form's first screen (its heading where it opens with one, and its first
    // fields), fades out where the form goes on, and grows from the top on
    // hover.
    expect(img.classes()).toEqual(expect.arrayContaining(['object-cover', 'object-top', 'mask-b-from-75%', 'origin-top']))
    expect(sourcesOf(card)).toEqual([
      ['image/avif', `${FORM}-390.a1a1a1a1a1a1.avif 390w, ${FORM}-780.c3c3c3c3c3c3.avif 780w`, TEMPLATE_THUMB_SIZES],
    ])
    expect(card.find('[data-testid="template-card-cover"]').exists()).toBe(false)
    expect(card.html()).not.toContain(STOCK)
  })

  it('loads the first card\'s form at once when it is the hub\'s first image', () => {
    const img = mount(SingleTemplate, { props: { template: plain, thumb: thumbFor(plain.slug), priority: true }, global })
      .get('[data-testid="template-card-thumb"]')
    expect(img.attributes()).toMatchObject({ loading: 'eager', fetchpriority: 'high' })
    expect(img.attributes('decoding')).toBeUndefined()
  })

  it('puts the cover before the form', () => {
    const card = mount(SingleTemplate, { props: { template: covered, thumb: thumbFor(covered.slug) }, global })
    expect(card.find('[data-testid="template-card-cover"]').exists()).toBe(true)
    expect(card.find('[data-testid="template-card-thumb"]').exists()).toBe(false)
  })

  it('shows the placeholder, and never the catalog photo, without a cover or a thumbnail', () => {
    const card = mount(SingleTemplate, { props: { template: plain }, global })
    expect(card.find('img').exists()).toBe(false)
    expect(card.html()).not.toContain(STOCK)
  })

  it('shows the placeholder when the form does not load', async () => {
    const card = mount(SingleTemplate, { props: { template: plain, thumb: thumbFor(plain.slug) }, global })
    await card.get('[data-testid="template-card-thumb"]').trigger('error')
    expect(card.find('img').exists()).toBe(false)
  })
})

describe('a featured gallery card', () => {
  it('draws the cover as its 2.2:1 banner, at every width', () => {
    const card = mount(TemplateGalleryCard, { props: { template: covered, featured: true }, global })
    const img = card.get('[data-testid="gallery-card-cover"]')
    expect(img.classes()).toEqual(expect.arrayContaining(['aspect-[11/5]', 'w-full', 'object-cover']))
    expect(img.attributes()).toMatchObject({ src: `${COVER}-cover.c0ffee12.jpg`, sizes: TEMPLATE_COVER_BANNER_SIZES, alt: '', loading: 'lazy' })
    expect(sourcesOf(card)).toEqual([
      ['image/avif', srcset('avif'), TEMPLATE_COVER_BANNER_SIZES],
      ['image/webp', srcset('webp'), TEMPLATE_COVER_BANNER_SIZES],
    ])
    expect(card.html()).not.toContain(STOCK)
  })

  it('keeps the catalog image of a template without a cover, in the same banner', () => {
    const card = mount(TemplateGalleryCard, { props: { template: plain, featured: true }, global })
    expect(card.find('picture').exists()).toBe(false)
    const img = card.get('img')
    expect(img.attributes('src')).toBe(STOCK)
    // A row that mixes covers and catalog images keeps its titles in line.
    const banner = mount(TemplateGalleryCard, { props: { template: covered, featured: true }, global })
      .get('[data-testid="gallery-card-cover"]')
    const geometry = (classes: string[]) => classes.filter(name => /^(aspect-|h-|sm:h-|w-)/.test(name)).sort()
    expect(geometry(img.classes())).toEqual(geometry(banner.classes()))
  })

  it('shows no image when it is not featured, cover or not', () => {
    for (const template of [covered, plain]) {
      expect(mount(TemplateGalleryCard, { props: { template }, global }).find('img').exists()).toBe(false)
    }
  })
})
