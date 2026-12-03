import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { clearNuxtState, useNuxtApp, useState } from '#imports'
import BlogPage from '../../pages/blog/[slug].vue'
import { getBlogPost } from '../../data/seo/blog-posts.js'
import { PAGE_FIGURE_TYPES, PAGE_IMAGE_SOURCE_TYPES, pageImageKey } from '../../lib/seo/page-images.js'
import healthDeclarationRecord from '../../data/seo/page-images/blog/health-declaration-form/record.json'
import webhooksRecord from '../../data/seo/page-images/blog/make-vs-zapier-vs-n8n/record.json'
import signPdfRecord from '../../data/seo/page-images/blog/how-to-sign-a-pdf/record.json'
import bulkUpdateRecord from '../../data/seo/page-images/blog/bulk-update-pdf-word-forms/record.json'
import howToCreateRecord from '../../data/seo/page-images/blog/how-to-create-a-form/record.json'
import openQuestionsRecord from '../../data/seo/page-images/blog/open-ended-survey-questions/record.json'

// The figures inside a blog post's text (docs/seo/images/README.md, "Figures
// inside blog posts"): each shows under the section its record names, after
// that section's own figures, lazily, with its alt text, caption and link;
// the BlogPosting names every image the post shows, after the cover, by the
// very file each image element loads; and one the build found stale is
// neither shown nor named.

const state = vi.hoisted(() => ({
  slug: 'health-declaration-form',
  // Production loads the pages' images from the asset CDN, not the site origin.
  cdn: 'https://assets.formy.test/br',
}))

mockNuxtImport('useRoute', () => () => ({ path: `/blog/${state.slug}`, params: { slug: state.slug } }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
mockNuxtImport('usePublicAssetUrl', () => () => (path: string) => `${state.cdn}${path}`)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

type LinkTarget = string | { name?: string, path?: string }
const LinkStub = defineComponent({
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const href = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    return h('a', { href }, slots.default?.())
  },
})

const PHONE_SIZES = '(min-width: 328px) 288px, calc(100vw - 40px)'
const DIAGRAM_SIZES = '(min-width: 440px) 400px, calc(100vw - 40px)'
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

async function renderPost(slug: string, record: unknown, stale: string[] = []) {
  state.slug = slug
  clearNuxtState()
  useNuxtApp().$config.public.pageImagesStale = stale
  useState(`page-images:${pageImageKey(`/blog/${slug}`)}`).value = clone(record)
  const head = createHead()
  const html = await renderToString(BlogPage, { global: { stubs: { NuxtLink: LinkStub }, plugins: [head] } })
  const { headTags } = await renderSSRHead(head)
  return new DOMParser().parseFromString(`<html><head>${headTags}</head><body>${html}</body></html>`, 'text/html')
}

const jsonLd = (document: Document) => [...document.querySelectorAll('script[type="application/ld+json"]')]
  .map(script => JSON.parse(script.textContent || '{}'))
const blogPosting = (document: Document) => jsonLd(document).find(node => node['@type'] === 'BlogPosting')

function sectionOf(document: Document, heading: string) {
  const section = [...document.querySelectorAll('article section')].find(element => element.querySelector('h2')?.textContent?.trim() === heading)
  expect(section, heading).toBeTruthy()
  return section!
}

// What every figure inside a post's text is: lazy, never first in line, with
// its size, alt text and both formats at the widths it was made at.
function expectInBodyPicture(figure: Element, record: any, sizes: string) {
  const img = figure.querySelector('picture img')!
  expect(img.getAttribute('loading')).toBe('lazy')
  expect(img.hasAttribute('fetchpriority')).toBe(false)
  expect(img.getAttribute('alt')).toBe(record.alt)
  expect(img.getAttribute('width')).toBe(String(record.width))
  expect(img.getAttribute('height')).toBe(String(record.height))
  expect(img.getAttribute('sizes')).toBe(sizes)
  const webp = record.files.filter((file: any) => file.type === PAGE_FIGURE_TYPES.webp)
  expect(img.getAttribute('srcset')).toBe(webp.map((file: any) => `${state.cdn}${file.src} ${file.width}w`).join(', '))
  expect(img.getAttribute('src')).toBe(`${state.cdn}${webp.at(-1).src}`)
  const avif = figure.querySelector('picture source[type="image/avif"]')!
  expect(avif.getAttribute('sizes')).toBe(sizes)
  expect(avif.getAttribute('srcset')).toContain(`${state.cdn}${record.files.find((file: any) => file.type === PAGE_FIGURE_TYPES.avif).src}`)
  expect(figure.querySelector('figcaption')?.textContent).toContain(record.caption)
  return img.getAttribute('src')
}

const recordFigure = (record: any, id: string) => record.figures.find((figure: any) => figure.id === id)

afterEach(() => {
  clearNuxtState()
  useNuxtApp().$config.public.pageImagesStale = []
})

// The post that showed this first, /blog/form-116-explained, left the index on 26 Nov 2026 with its
// images (the tax guides wait for a professional review); the health declaration post has the same figure.
describe('a template\'s phone inside a post', () => {
  const phone = recordFigure(healthDeclarationRecord, 'health-declaration-phone')

  it('shows under its section, after the section\'s text, lazily, with its caption and link', async () => {
    const document = await renderPost('health-declaration-form', healthDeclarationRecord)
    const section = sectionOf(document, phone.section)
    const figure = section.querySelector('figure[data-page-figure="health-declaration-phone"]')!
    expect(figure).toBeTruthy()
    expect(section.lastElementChild).toBe(figure)
    expect(document.querySelectorAll('figure[data-page-figure="health-declaration-phone"]')).toHaveLength(1)
    expectInBodyPicture(figure, phone, PHONE_SIZES)
    // The phone keeps the template's own files.
    expect(phone.files.every((file: any) => file.src.startsWith('/img/figures/templates/health-declaration-form-template-phone-'))).toBe(true)
    const link = figure.querySelector('figcaption a')!
    expect(link.getAttribute('href')).toBe('/templates/health-declaration-form-template')
    expect(link.textContent).toBe(phone.link.label)
    // Only the cover loads first.
    expect(document.querySelectorAll('img[fetchpriority="high"]')).toHaveLength(1)
    expect(document.querySelector('figure[data-page-figure="cover"] img')?.getAttribute('fetchpriority')).toBe('high')
  })

  it('is named in the BlogPosting after the cover, by the file its image element loads', async () => {
    const document = await renderPost('health-declaration-form', healthDeclarationRecord)
    const { image } = blogPosting(document)
    expect(Array.isArray(image)).toBe(true)
    expect(image.map((node: any) => node['@id'])).toEqual([
      'https://formy.co.il/blog/health-declaration-form#cover',
      'https://formy.co.il/blog/health-declaration-form#figure-health-declaration-phone',
    ])
    expect(image[0].url).toBe(document.querySelector('figure[data-page-figure="cover"] img')?.getAttribute('src'))
    const shown = document.querySelector('figure[data-page-figure="health-declaration-phone"] img')?.getAttribute('src')
    expect(image[1]).toMatchObject({
      '@type': 'ImageObject',
      url: shown,
      contentUrl: shown,
      encodingFormat: 'image/webp',
      width: 780,
      height: 1688,
      caption: phone.caption,
      digitalSourceType: PAGE_IMAGE_SOURCE_TYPES.screenCapture.schema,
    })
  })

  it('hides alone when the build finds it stale, and leaves the cover alone in the markup', async () => {
    const document = await renderPost('health-declaration-form', healthDeclarationRecord, ['/blog/health-declaration-form#health-declaration-phone'])
    expect(document.querySelector('figure[data-page-figure="health-declaration-phone"]')).toBeNull()
    expect(document.querySelector('figure[data-page-figure="cover"]')).not.toBeNull()
    const { image } = blogPosting(document)
    expect(Array.isArray(image)).toBe(false)
    expect(image['@id']).toBe('https://formy.co.il/blog/health-declaration-form#cover')
  })

  it('stays when the build finds the cover stale, after the picture the post shows instead', async () => {
    const document = await renderPost('health-declaration-form', healthDeclarationRecord, ['/blog/health-declaration-form'])
    expect(document.querySelector('figure[data-page-figure="cover"]')).toBeNull()
    expect(document.querySelector('figure[data-page-figure="health-declaration-phone"]')).not.toBeNull()
    const { image } = blogPosting(document)
    const post = getBlogPost('health-declaration-form')!
    expect(image).toHaveLength(2)
    expect(image[0]).toBe(`${state.cdn}${post.heroImage}`)
    expect(image[1]['@id']).toBe('https://formy.co.il/blog/health-declaration-form#figure-health-declaration-phone')
  })

  it('shows nowhere, and is named nowhere, when its section is not in the post', async () => {
    const record = clone(healthDeclarationRecord)
    recordFigure(record, 'health-declaration-phone').section = 'פרק שאין בפוסט'
    const document = await renderPost('health-declaration-form', record)
    expect(document.querySelector('figure[data-page-figure="health-declaration-phone"]')).toBeNull()
    expect(Array.isArray(blogPosting(document).image)).toBe(false)
  })
})

describe('a diagram inside a post', () => {
  const slug = 'make-vs-zapier-vs-n8n'
  const path = `/blog/${slug}`
  const diagram = recordFigure(webhooksRecord, 'webhook-flow')

  it('shows under its section, plain and lazy, at the width it is drawn at', async () => {
    const document = await renderPost(slug, webhooksRecord)
    const drawn = sectionOf(document, diagram.section).querySelector('figure[data-page-figure="webhook-flow"]')!
    expect(drawn).toBeTruthy()
    expect(drawn.className).toContain('max-w-[25rem]')
    expect(drawn.querySelector('figcaption a')).toBeNull()
    expectInBodyPicture(drawn, diagram, DIAGRAM_SIZES)
  })

  it('is named after the cover in the BlogPosting and the HowTo alike, by the file its image element loads', async () => {
    const document = await renderPost(slug, webhooksRecord)
    const { image } = blogPosting(document)
    expect(image.map((node: any) => node['@id'])).toEqual([`https://formy.co.il${path}#cover`, `https://formy.co.il${path}#figure-webhook-flow`])
    expect(image.map((node: any) => node.url)).toEqual(['cover', 'webhook-flow']
      .map(id => document.querySelector(`figure[data-page-figure="${id}"] img`)?.getAttribute('src')))
    expect(image[1].digitalSourceType).toBe(PAGE_IMAGE_SOURCE_TYPES.digitalCreation.schema)
    expect(jsonLd(document).find(node => node['@type'] === 'HowTo').image).toEqual(image)
  })

  it('hides alone when the build finds it stale, and leaves the cover as the post\'s one image', async () => {
    const document = await renderPost(slug, webhooksRecord, [`${path}#webhook-flow`])
    expect(document.querySelector('figure[data-page-figure="webhook-flow"]')).toBeNull()
    expect(document.querySelector('figure[data-page-figure="cover"]')).not.toBeNull()
    expect(blogPosting(document).image['@id']).toBe(`https://formy.co.il${path}#cover`)
  })

  it('shows none while the post waits for a render', async () => {
    const document = await renderPost(slug, { ...clone(webhooksRecord), pending: { reason: 'the post changes on Sunday' } })
    expect(document.querySelector('figure[data-page-figure="webhook-flow"]')).toBeNull()
  })
})

describe('captures of the product inside a post', () => {
  const POSTS = [['how-to-create-a-form', howToCreateRecord], ['open-ended-survey-questions', openQuestionsRecord]] as const
  const RTL_SECTION = 'שאלות פתוחות בעברית וב-RTL — מה שחשוב לבדוק'
  const capturesOf = (record: any) => record.figures.filter((figure: any) => figure.kind === 'capture')
  // A capture shows at the CSS width it had on the screen, or as wide as the
  // text where that is narrower: below 640px the text is 100vw - 40px. The
  // figure is 2px wider than its image, for the plain frame's 1px border on
  // each side, so the image is drawn pixel for pixel.
  const captureSizes = (width: number) => `(min-width: ${width + 42}px) ${width}px, calc(100vw - 42px)`

  it.each(POSTS)('show under their sections in /blog/%s, plain and lazy, never wider than they were on the screen', async (slug, record) => {
    const document = await renderPost(slug, record)
    const captures = capturesOf(record)
    expect(captures.length).toBeGreaterThanOrEqual(2)
    for (const capture of captures) {
      const shown = sectionOf(document, capture.section).querySelector(`figure[data-page-figure="${capture.id}"]`)!
      expect(shown, capture.id).toBeTruthy()
      expect(document.querySelectorAll(`figure[data-page-figure="${capture.id}"]`)).toHaveLength(1)
      const width = capture.crop.width
      expect(capture.files.map((file: any) => file.width).sort((a: number, b: number) => a - b)).toEqual([width, width, width * 2, width * 2])
      expect(width).toBeLessThanOrEqual(560)
      expect(shown.getAttribute('style')?.replace(/\s/g, '')).toContain(`max-width:${width + 2}px`)
      expect(shown.className).toContain('mx-auto')
      expect(shown.querySelector('figcaption a')).toBeNull()
      expectInBodyPicture(shown, capture, captureSizes(width))
      // Its caption says the day it was captured, as d.m.yyyy, and that its
      // data is a sample.
      const [year, month, day] = capture.capturedAt.split('-').map(Number)
      expect(capture.caption).toContain(`${day}.${month}.${year}`)
      expect(capture.caption).toContain('לדוגמה')
    }
    expect(document.querySelectorAll('img[fetchpriority="high"]')).toHaveLength(1)
  })

  it('come after their section\'s text, in the order of their entries', async () => {
    const document = await renderPost('open-ended-survey-questions', openQuestionsRecord)
    const section = sectionOf(document, RTL_SECTION)
    const figures = [...section.querySelectorAll('figure[data-page-figure]')]
    expect(figures.map(figure => figure.getAttribute('data-page-figure'))).toEqual(['answer-on-phone', 'responses-table'])
    expect(section.lastElementChild).toBe(figures.at(-1))
    const text = [...section.children].filter(child => !child.matches('figure'))
    expect(text.length).toBeGreaterThan(1)
    expect(text.every(child => child.compareDocumentPosition(figures[0]) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
  })

  it.each(POSTS)('are named in /blog/%s\'s BlogPosting and HowTo in page order, as screen captures, by the files their image elements load', async (slug, record) => {
    const document = await renderPost(slug, record)
    const { image } = blogPosting(document)
    const shown = [...document.querySelectorAll('article figure[data-page-figure]')].map(figure => figure.getAttribute('data-page-figure'))
    expect(shown).toEqual(['cover', ...capturesOf(record).map((capture: any) => capture.id)])
    expect(image.map((node: any) => node['@id'])).toEqual(shown.map(id => `https://formy.co.il/blog/${slug}#${id === 'cover' ? 'cover' : `figure-${id}`}`))
    expect(image.map((node: any) => node.url)).toEqual(shown.map(id => document.querySelector(`figure[data-page-figure="${id}"] img`)?.getAttribute('src')))
    for (const node of image.slice(1)) {
      expect(node).toMatchObject({ '@type': 'ImageObject', contentUrl: node.url, encodingFormat: 'image/webp', digitalSourceType: PAGE_IMAGE_SOURCE_TYPES.screenCapture.schema })
      expect(node.url.startsWith(`${state.cdn}/img/figures/blog/${slug}-`)).toBe(true)
    }
    expect(jsonLd(document).find(node => node['@type'] === 'HowTo').image).toEqual(image)
  })

  it('leave out the one the build found stale, and keep the others', async () => {
    const path = '/blog/open-ended-survey-questions'
    const document = await renderPost('open-ended-survey-questions', openQuestionsRecord, [`${path}#answer-on-phone`])
    expect(document.querySelector('figure[data-page-figure="answer-on-phone"]')).toBeNull()
    expect(sectionOf(document, RTL_SECTION).querySelector('figure[data-page-figure="responses-table"]')).not.toBeNull()
    const ids = blogPosting(document).image.map((node: any) => node['@id'])
    expect(ids).toHaveLength(capturesOf(openQuestionsRecord).length)
    expect(ids).not.toContain(`https://formy.co.il${path}#figure-answer-on-phone`)
  })

  it('show none while the post waits for a render', async () => {
    const document = await renderPost('how-to-create-a-form', { ...clone(howToCreateRecord), pending: { reason: 'the post changes on Sunday' } })
    expect(document.querySelectorAll('figure[data-page-figure]:not([data-page-figure="cover"])')).toHaveLength(0)
  })
})

describe('the images a post\'s own sections show', () => {
  it('are named after the cover, by the JPEG their image elements load', async () => {
    const post = getBlogPost('how-to-sign-a-pdf')!
    const figures = post.sections.flatMap((section: any) => section.figures || [])
    expect(figures.length).toBeGreaterThan(0)
    const document = await renderPost('how-to-sign-a-pdf', signPdfRecord)
    const { image } = blogPosting(document)
    expect(image[0]['@id']).toBe('https://formy.co.il/blog/how-to-sign-a-pdf#cover')
    const shown = [...document.querySelectorAll('article section figure:not([data-page-figure]) img')].map(img => img.getAttribute('src'))
    expect(shown).toEqual(figures.map((figure: any) => `${state.cdn}${figure.jpg}`))
    // In page order: each section's own figures, then the figures inside its text.
    expect(image.slice(1).map((node: any) => node['@id'] ?? node.url)).toEqual(post.sections.flatMap((section: any) => [
      ...(section.figures || []).map((figure: any) => `${state.cdn}${figure.jpg}`),
      ...signPdfRecord.figures.filter((figure: any) => figure.section === section.heading)
        .map((figure: any) => `https://formy.co.il/blog/how-to-sign-a-pdf#figure-${figure.id}`),
    ]))
    // The figures inside the text have an @id of their own; these have none.
    expect(image.slice(1).filter((node: any) => !node['@id'])).toEqual(figures.map((figure: any) => ({
      '@type': 'ImageObject',
      url: `${state.cdn}${figure.jpg}`,
      contentUrl: `${state.cdn}${figure.jpg}`,
      encodingFormat: 'image/jpeg',
      width: figure.width,
      height: figure.height,
      caption: figure.caption,
      creator: { '@id': 'https://formy.co.il/#organization' },
      creditText: 'Formy',
      copyrightNotice: '© Formy מבית CodePal',
    })))
  })

  it('leave a post that shows only its cover with one image object', async () => {
    const document = await renderPost('bulk-update-pdf-word-forms', bulkUpdateRecord)
    const { image } = blogPosting(document)
    expect(Array.isArray(image)).toBe(false)
    expect(image['@id']).toBe('https://formy.co.il/blog/bulk-update-pdf-word-forms#cover')
    expect(image.url).toBe(document.querySelector('figure[data-page-figure="cover"] img')?.getAttribute('src'))
  })
})
