import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type PropType } from 'vue'
import { mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import SignaturePage from '../../pages/features/digital-signature.vue'
import SendForSignaturePage from '../../pages/features/send-for-signature.vue'
import { getSolutionPage } from '../../data/seo/solution-pages.js'
import { OG_CARDS } from '../../data/seo/og-cards.js'
import { LEGACY_MARKETING_REDIRECTS } from '../../lib/seo/internal-ref.js'

const pageRoute = vi.hoisted(() => ({
  path: '/features/digital-signature',
  params: { slug: 'digital-signature' },
}))
const actor = vi.hoisted(() => ({
  authenticated: false,
  local: false,
  selfHosted: false,
  registration: false,
}))

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => actor.local),
}))
mockNuxtImport('useFeatureFlag', () => (name: string) =>
  name === 'self_hosted' ? actor.selfHosted : actor.registration)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => pageRoute)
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
    const path = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    const query = typeof target === 'object' && target.query ? `?${new URLSearchParams(target.query)}` : ''
    return h('a', { href: path + query }, slots.default?.())
  },
})

const stubs = { NuxtLink: LinkStub, UIcon: true }
const wrappers: ReturnType<typeof mount>[] = []
// The 2026-11-05 verdict: the document queries ask to sign a PDF they already have, so the H1 names it.
const heading = 'חתימה דיגיטלית אונליין: הלקוח חותם מהנייד על טופס או על PDF שהעליתם'

function renderPage() {
  const wrapper = mount(SignaturePage, { global: { stubs, plugins: [createHead()] } })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  pageRoute.path = '/features/digital-signature'
  Object.assign(actor, { authenticated: false, local: false, selfHosted: false, registration: false })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('signature capability intent and existing handoffs', () => {
  it('server-renders the form purpose, qualified public access and early workflow links', async () => {
    const head = createHead()
    const html = await renderToString(SignaturePage, { global: { stubs, plugins: [head] } })
    const body = new DOMParser().parseFromString(html, 'text/html')
    const hero = body.querySelector('section[aria-labelledby="ds-hero-heading"]')!

    expect(body.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(hero.querySelector('h1')?.textContent?.trim()).toBe(heading)
    expect(hero.textContent).toContain('בטופס ציבורי שאינו דורש התחברות')
    expect(hero.querySelector('a[href="#use-cases"]')?.textContent).toContain('איסוף חתימות מרחוק')
    expect(hero.querySelector('a[href="/features/send-for-signature"]')?.textContent).toContain('שליחת מסמך לחתימה')
    expect(hero.querySelector('a[href="/blog/how-to-sign-a-pdf"]')).not.toBeNull()
  })

  it('renders matching capability metadata and WebPage headline with a self-canonical', async () => {
    const head = createHead()
    await renderToString(SignaturePage, { global: { stubs, plugins: [head] } })
    const { headTags } = await renderSSRHead(head)
    const document = new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html')
    const meta = (name: string) => document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')

    expect(document.title).toBe('חתימה דיגיטלית אונליין על מסמכים וטפסים, מהנייד | Formy')
    expect(meta('description')).toContain('חתימה דיגיטלית אונליין')
    expect(meta('description')).toContain('יומן ביקורת')
    expect(meta('og:title')).toBe(document.title)
    expect(meta('twitter:title')).toBe(document.title)
    expect(meta('og:description')).toBe(meta('description'))
    const bytes = readFileSync(resolve(__dirname, '../../public/img/og/digital-signature.jpg'))
    const hash = createHash('sha256').update(bytes).digest('hex')
    expect(meta('og:image')).toBe(`https://formy.co.il/img/og/digital-signature.${hash}.jpg`)
    expect(meta('twitter:image')).toBe(meta('og:image'))
    for (const name of ['og:image', 'twitter:image']) {
      expect(document.querySelectorAll(`meta[name="${name}"], meta[property="${name}"]`)).toHaveLength(1)
    }
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://formy.co.il/features/digital-signature')
    expect(meta('robots') || '').not.toMatch(/noindex|none/)
    const schemas = [...document.querySelectorAll('script[type="application/ld+json"]')].map(script => JSON.parse(script.textContent || '{}'))
    expect(schemas.find(schema => schema['@type'] === 'WebPage')?.headline).toBe(heading)
  })

  it('server-renders the sender card byte fingerprint in both social image tags', async () => {
    pageRoute.path = '/features/send-for-signature'
    const head = createHead()
    await renderToString(SendForSignaturePage, { global: { stubs, plugins: [head] } })
    const { headTags } = await renderSSRHead(head)
    const document = new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html')
    const bytes = readFileSync(resolve(__dirname, '../../public/img/og/send-for-signature.jpg'))
    const hash = createHash('sha256').update(bytes).digest('hex')
    const expected = `https://formy.co.il/img/og/send-for-signature.${hash}.jpg`
    for (const name of ['og:image', 'twitter:image']) {
      const tags = document.querySelectorAll(`meta[name="${name}"], meta[property="${name}"]`)
      expect(tags).toHaveLength(1)
      expect(tags[0].getAttribute('content')).toBe(expected)
    }
  })

  it('keeps the signature social-card subtitle aligned with form collection and PDF generation', () => {
    const card = OG_CARDS.find(item => item.id === 'digital-signature')
    expect(card?.sub).toBe('טפסים בעברית · חתימה מהנייד · הפקת PDF מההגשה')
    expect(card?.sub).not.toMatch(/תוקף משפטי|תיעוד מלא|PDF חתום/)
  })

  it('distinguishes an existing PDF and a local inspector from Formy form collection', () => {
    const wrapper = renderPage()
    const pdfFaq = wrapper.findAll('details').find(item => item.find('summary').text() === 'אפשר להשתמש ב-Formy כדי לחתום על PDF קיים?')!
    // Original-PDF mode signs an uploaded, unsigned PDF (bb93725d9, in production since 2026-09-22).
    expect(pdfFaq.find('p').text()).toContain('"טופס על גבי PDF מקורי"')
    expect(pdfFaq.find('p').text()).toContain('עד 10 MiB ו-30 עמודים')
    expect(pdfFaq.find('p').text()).toContain('PDF חדש מההגשה')
    // The knowledge hub of links is gone (2026-11-05 verdict); each link now sits in the section it serves.
    const inspection = wrapper.get('#signature-evidence a[href="/tools/signature-verification"]')
    expect(inspection.text()).toBe('כלי הזיהוי הראשוני של קובץ חתימה')
    expect(inspection.element.parentElement?.textContent).toContain('הוא אינו מבצע אימות קריפטוגרפי')
    expect(wrapper.get('#comparison a[href="/blog/digital-signature-software-israel"]').text()).toContain('השוואת מערכות')
    expect(wrapper.find('#knowledge-hub').exists()).toBe(false)
    expect(wrapper.find('a[href="/tools/signature-maker"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/blog/free-digital-signature"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/blog/mobile-digital-signature"]').exists()).toBe(true)
  })

  it.each([
    { name: 'anonymous', authenticated: false, local: false, selfHosted: false, registration: false, destination: 'register' },
    { name: 'authenticated', authenticated: true, local: false, selfHosted: false, registration: false, destination: 'forms-create' },
    { name: 'local actor', authenticated: false, local: true, selfHosted: true, registration: false, destination: 'forms-create' },
    { name: 'closed self-hosted registration', authenticated: false, local: false, selfHosted: true, registration: false, destination: 'login' },
    { name: 'open self-hosted registration', authenticated: false, local: false, selfHosted: true, registration: true, destination: 'register' },
  ])('preserves $name CTA destinations and explicit refs', async (mode) => {
    Object.assign(actor, mode)
    const wrapper = renderPage()
    await nextTick()
    const targets = wrapper.findAllComponents(LinkStub).map(link => link.props('to'))
    expect(targets).toContainEqual({ name: mode.destination, query: { ref: 'features_digital_signature' } })
    expect(targets).toContainEqual({ name: mode.destination, query: { ref: 'features_digital_signature_final' } })
    expect(targets).toContainEqual({ name: 'templates', state: { ref: 'features_digital_signature' } })
  })

  it('describes repeat collection in #use-cases, where /solutions/digital-signature now answers 301', () => {
    // The solution merged into this page on 2026-11-05 (helpful content audit, owner's list item 10).
    expect(LEGACY_MARKETING_REDIRECTS['/solutions/digital-signature']).toBe('/features/digital-signature')
    expect(getSolutionPage('digital-signature')).toBeNull()
    const wrapper = renderPage()
    const useCases = wrapper.get('#use-cases')
    expect(useCases.get('h2').text()).toBe('טופס אחד לתהליך שחוזר, הגשה נפרדת לכל חותם')
    expect(useCases.text()).toContain('כל מילוי נשמר כהגשה נפרדת')
    expect(useCases.text()).toContain('קישור ציבורי אינו רשימת נמענים')
    expect(useCases.text()).toContain('בסבב חתימות כל משתתף מקבל קישור אישי במייל')
    expect(useCases.text()).toContain('נשלחה, נפתחה או נענתה')
    expect(useCases.findAll('li')).toHaveLength(8)
    expect(wrapper.find('a[href^="/solutions/digital-signature"]').exists()).toBe(false)
  })
})
