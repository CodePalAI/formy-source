import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type PropType } from 'vue'
import { enableAutoUnmount, mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import PaperFormPage from '../../pages/features/paper-form-to-digital.vue'
import {
  FAQ_ITEMS,
  GUEST_CONVERTER,
  GUEST_FAQ_ANSWER,
  NO_SIGNUP_QUESTION,
  PAGE,
  PAPER_FORM_PUBLISHED_AT,
  PAPER_FORM_VERIFIED_AT,
  SECTION_NAV,
  SETUP_STEPS,
} from '../../data/seo/paper-form-to-digital.js'
import { SIGNATURE_SCREENSHOTS } from '../../data/seo/signature-screenshots.js'
enableAutoUnmount(afterEach)

/*
 * /features/paper-form-to-digital renders its copy from its data module
 * (test/unit/paper-form-to-digital-page.test.ts pins those facts to the code).
 * This spec checks what only a render shows: the server HTML carries the
 * answer, the boundaries, the steps, the FAQ and the real original-PDF
 * captures; the structured data mirrors what is visible; and the CTA is a
 * real signup (there is no converter to try without an account).
 */

const actor = vi.hoisted(() => ({
  authenticated: false,
  local: false,
  selfHosted: false,
  registration: false,
  guestAi: false,
}))

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => actor.local),
}))
mockNuxtImport('useFeatureFlag', () => (name: string) =>
  name === 'self_hosted' ? actor.selfHosted : name === 'guest_ai.enabled' ? actor.guestAi : actor.registration)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => ({ path: '/features/paper-form-to-digital' }))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

type LinkTarget = string | {
  name?: string
  path?: string
  query?: Record<string, string>
  state?: Record<string, string>
}

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const path = typeof target === 'string'
      ? target
      : target.path || (target.name === 'forms-create' ? '/forms/create' : `/${target.name || ''}`)
    const query = typeof target === 'object' && target.query ? `?${new URLSearchParams(target.query)}` : ''
    return h('a', { href: path + query }, slots.default?.())
  },
})

async function renderPage() {
  const head = createHead()
  const html = await renderToString(PaperFormPage, {
    global: { stubs: { NuxtLink: LinkStub }, plugins: [head] },
  })
  const { headTags } = await renderSSRHead(head)
  return new DOMParser().parseFromString(`<html><head>${headTags}</head><body>${html}</body></html>`, 'text/html')
}

function jsonLd(document: Document) {
  return [...document.querySelectorAll('script[type="application/ld+json"]')]
    .map((script) => JSON.parse(script.textContent || '{}'))
    .flatMap((node) => (Array.isArray(node) ? node : node['@graph'] || [node]))
}

const text = (element: Element | null) => (element?.textContent || '').replace(/\s+/g, ' ').trim()

beforeEach(() => {
  Object.assign(actor, { authenticated: false, local: false, selfHosted: false, registration: false, guestAi: false })
})

describe('/features/paper-form-to-digital', () => {
  it('server-renders one h1, the answer-first opening and the no-account boundary', async () => {
    const document = await renderPage()
    const hero = document.querySelector('section[aria-labelledby="paper-hero-heading"]')!

    expect(document.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    expect(text(document.querySelector('h1'))).toBe(PAGE.heading)
    expect(text(hero.querySelector('[data-testid="paper-form-answer"]'))).toBe(PAGE.answer)
    expect(text(hero.querySelector('[data-testid="paper-form-statement"]'))).toBe(PAGE.statement)
    expect(PAGE.statement).toContain('אחרי פתיחת חשבון')
    expect(PAGE.statement).toContain('העיצוב, הרקע והעמודים של המקור לא עוברים לטופס החדש')
    expect(text(hero.querySelector('[data-testid="paper-form-byline"]'))).toContain('תומר גל')
    for (const { id } of SECTION_NAV) expect(document.getElementById(id), id).not.toBeNull()
  })

  it('states the files, the limits, the privacy terms and the paths around the conversion', async () => {
    const document = await renderPage()
    const files = text(document.querySelector('#files'))
    for (const fact of ['DOCX', 'DOC', 'XLSX', 'PPTX', 'HEIC', '15MB', '40MB', 'עד 40']) {
      expect(files).toContain(fact)
    }
    const privacy = text(document.querySelector('#privacy'))
    expect(privacy).toContain('OpenAI')
    expect(privacy).toContain('עד 30 יום')
    expect(privacy).toContain('אחרי 24 שעות')
    expect(document.querySelector('#privacy a[href="/privacy-policy#ai"]')).not.toBeNull()
    expect(document.querySelector('#how a[href="/help/pdf-to-online-form"]')).not.toBeNull()
    expect(document.querySelector('#signature a[href="/blog/how-to-sign-a-pdf"]')).not.toBeNull()
    expect(document.querySelector('#no-ai a[href="/features/form-templates"]')).not.toBeNull()
    // No AI-import capture exists yet: the only product images are #25's real
    // original-PDF screenshots, with their own alt text and captions.
    const images = [...document.querySelectorAll('main img, section img')]
      .filter((image) => image.getAttribute('alt'))
    expect(images.map((image) => image.getAttribute('alt'))).toEqual([
      SIGNATURE_SCREENSHOTS.pdfEditor.alt,
      SIGNATURE_SCREENSHOTS.pdfRespondentPhone.alt,
    ])
    expect(document.body.innerHTML).not.toContain('form-editor-he')
  })

  it('keeps the canonical and mirrors the visible steps and FAQ in its structured data', async () => {
    const document = await renderPage()
    const meta = (name: string) =>
      document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')
    const nodes = jsonLd(document)
    const webPage = nodes.find((node) => node['@type'] === 'WebPage')
    const howTo = nodes.find((node) => node['@type'] === 'HowTo')
    const faq = nodes.find((node) => node['@type'] === 'FAQPage')

    expect(document.title).toBe('המרת טופס נייר, PDF או Word לטופס דיגיטלי | Formy')
    expect(meta('description')).toBe(PAGE.description)
    expect(meta('og:description')).toBe(meta('description'))
    expect(meta('twitter:description')).toBe(meta('description'))
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href'))
      .toBe('https://formy.co.il/features/paper-form-to-digital')
    expect(meta('robots') || '').not.toMatch(/noindex|none/)

    expect(webPage.dateModified).toBe(PAPER_FORM_VERIFIED_AT)
    expect(webPage.datePublished).toBe(PAPER_FORM_PUBLISHED_AT)
    expect(webPage.author.name).toBe('תומר גל')
    expect(nodes.some((node) => node['@type'] === 'SoftwareApplication')).toBe(false)
    expect(JSON.stringify(nodes)).not.toContain('speakable')

    const visibleSteps = [...document.querySelectorAll('#how ol > li')]
    expect(howTo.step.map((step: { text: string }) => step.text))
      .toEqual(visibleSteps.map((item) => text(item.querySelector('p'))))
    expect(howTo.step.map((step: { name: string }) => step.name))
      .toEqual(visibleSteps.map((item) => text(item.querySelector('h3')).replace(/^\d+\.\s*/, '')))
    expect(howTo.step).toHaveLength(SETUP_STEPS.length)

    expect(faq.mainEntity.map((item: { name: string }) => item.name))
      .toEqual([...document.querySelectorAll('#faq h3')].map((item) => text(item)))
    expect(faq.mainEntity.map((item: { acceptedAnswer: { text: string } }) => item.acceptedAnswer.text))
      .toEqual([...document.querySelectorAll('#faq h3 + p')].map((item) => text(item)))
    expect(faq.mainEntity).toHaveLength(FAQ_ITEMS.length)
  })

  it.each([
    { name: 'anonymous', flags: {}, path: '/register' },
    { name: 'authenticated', flags: { authenticated: true }, path: '/forms/create' },
    { name: 'local actor', flags: { local: true }, path: '/forms/create' },
    { name: 'self-hosted', flags: { selfHosted: true }, path: '/login' },
    { name: 'self-hosted with registration', flags: { selfHosted: true, registration: true }, path: '/register' },
  ])('sends the $name CTA into the real flow, with its existing refs', async ({ flags, path }) => {
    Object.assign(actor, flags)
    const ssrDocument = await renderPage()
    const ssrPath = actor.local ? '/forms/create' : actor.selfHosted && !actor.registration ? '/login' : '/register'
    for (const ref of ['features_paper_form', 'features_paper_form_final']) {
      expect(ssrDocument.querySelector(`a[href="${ssrPath}?ref=${ref}"]`)).not.toBeNull()
    }
    expect(ssrDocument.body.innerHTML).not.toContain('forms/create/guest')

    const wrapper = mount(PaperFormPage, {
      global: { stubs: { NuxtLink: LinkStub }, plugins: [createHead()] },
    })
    await nextTick()
    const document = wrapper.element

    expect(document.querySelector(`a[href="${path}?ref=features_paper_form"]`)).not.toBeNull()
    expect(document.querySelector(`a[href="${path}?ref=features_paper_form_final"]`)).not.toBeNull()
  })

  // The accessibility audit of 2026-10-24 found these on this page.
  it('paints its closing heading white on the night band', async () => {
    // The base rule paints h1-h6 near-black; the section's text-white does not
    // reach the heading, so it names its own colour.
    const document = await renderPage()
    const heading = document.getElementById('paper-final-heading')!
    expect(heading.closest('section')!.classList).toContain('bg-ink-950')
    expect(heading.classList).toContain('text-white')
  })

  it('puts the hero action\'s white label on the text-safe sweep', async () => {
    // White on the bright sweep fell to 2.43:1 at its cyan end.
    const document = await renderPage()
    const start = document.querySelector('[data-testid="paper-form-start"]')!
    expect([...start.classList]).toEqual(expect.arrayContaining(['bg-brand-gradient-strong', 'text-white', 'hover:brightness-105']))
    expect(start.classList).not.toContain('bg-brand-gradient')
  })

  it('splits the hero only while its section has room for the text size', async () => {
    // At 200% text the twelve-column grid pushed "בקצרה" 32px off the page;
    // test/browser/paper-form-hero-text-size.test.ts measures the layout.
    const document = await renderPage()
    const hero = document.querySelector('section[aria-labelledby="paper-hero-heading"]')!
    const aside = hero.querySelector('aside[aria-labelledby="paper-facts-heading"]')!
    expect(hero.classList).toContain('@container')
    expect(aside.classList).toContain('lg:@min-[56rem]:col-span-5')
    expect(aside.classList).not.toContain('lg:col-span-5')
  })

  it('offers no converter while the gate is closed, in the page and its structured data', async () => {
    const document = await renderPage()
    const faq = jsonLd(document).find((node) => node['@type'] === 'FAQPage')
    const noSignup = faq.mainEntity.find((item: { name: string }) => item.name === NO_SIGNUP_QUESTION)

    expect(document.querySelector('[data-testid="paper-form-guest-converter"]')).toBeNull()
    expect(document.getElementById('try')).toBeNull()
    expect(noSignup.acceptedAnswer.text).toContain('אין ב-Formy ממיר פתוח לגולשים')
    expect(text(document.querySelector('#not'))).toContain('אין ממיר פתוח בלי חשבון')
  })

  it('describes the open converter honestly, and the FAQ says the same in both places', async () => {
    actor.guestAi = true
    const document = await renderPage()
    const section = document.querySelector('[data-testid="paper-form-guest-converter"]')!
    const faq = jsonLd(document).find((node) => node['@type'] === 'FAQPage')
    const noSignup = faq.mainEntity.find((item: { name: string }) => item.name === NO_SIGNUP_QUESTION)
    const visible = [...document.querySelectorAll('#faq h3')].find((item) => text(item) === NO_SIGNUP_QUESTION)

    expect(section.getAttribute('id')).toBe('try')
    expect(text(section.querySelector('h2'))).toBe(GUEST_CONVERTER.heading)
    for (const line of GUEST_CONVERTER.limits) expect(text(section)).toContain(line)
    // The widget itself asks the API live, so the cached server HTML carries
    // only the placeholder, never a form that might no longer work.
    expect(section.querySelector('input[type="file"]')).toBeNull()
    expect(text(section)).toContain(GUEST_CONVERTER.checking)
    expect(noSignup.acceptedAnswer.text).toBe(GUEST_FAQ_ANSWER)
    expect(text(visible?.nextElementSibling ?? null)).toBe(GUEST_FAQ_ANSWER)
    expect(text(document.querySelector('#not'))).not.toContain('אין ממיר פתוח בלי חשבון')
    expect(document.querySelectorAll('h1')).toHaveLength(1)
  })
})
