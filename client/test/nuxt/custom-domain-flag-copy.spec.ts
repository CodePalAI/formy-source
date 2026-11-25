import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, type Component, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { useState } from '#app'
import FeaturesIndex from '../../pages/features/index.vue'
import AppointmentBooking from '../../pages/features/appointment-booking.vue'
import ConditionalLogic from '../../pages/features/conditional-logic.vue'
import QuizBuilder from '../../pages/features/quiz-builder.vue'
import FormTemplates from '../../pages/features/form-templates.vue'
import EmbedForms from '../../pages/features/embed-forms.vue'
import FileUpload from '../../pages/features/file-upload.vue'
import DigitalSignature from '../../pages/features/digital-signature.vue'
import QrCodeForms from '../../pages/features/qr-code-forms.vue'
import WhiteLabel from '../../pages/features/white-label.vue'
import FormBranding from '../../pages/features/form-branding.vue'

// Production serves custom_domains=false, so no page may sell a domain the
// service cannot connect. The domain copy has to come back on its own when
// the flag flips, which is why each page is rendered in both states.
const route = vi.hoisted(() => ({ path: '/features' }))
mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => false),
  isLocalActorMode: computed(() => false),
}))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

type LinkTarget = string | { name?: string; path?: string; query?: Record<string, string>; state?: Record<string, string> }
const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const path = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    return h('a', { href: path }, slots.default?.())
  },
})
const stubs = { NuxtLink: LinkStub, UIcon: true }

const setDomainsFlag = (value: boolean) => {
  useState<Record<string, unknown>>('featureFlags', () => ({})).value = { custom_domains: value }
}

const squash = (value: string | null | undefined) => (value || '').replace(/\s+/g, ' ').trim()

async function renderPage(component: Component, path: string) {
  route.path = path
  const head = createHead()
  const html = await renderToString(component, { global: { stubs, plugins: [head] } })
  const body = new DOMParser().parseFromString(html, 'text/html')
  const { headTags } = await renderSSRHead(head)
  const metadata = new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html')
  const schemas: Record<string, any>[] = [...metadata.querySelectorAll('script[type="application/ld+json"]')]
    .map(script => JSON.parse(script.textContent || '{}'))
  const metaText = [...metadata.querySelectorAll('meta[content]')].map(meta => meta.getAttribute('content')).join(' ')
  return {
    body,
    schemas,
    bodyText: squash(body.body.textContent),
    // Everything a crawler or an answer engine reads besides the body.
    machineText: `${metadata.title} ${metaText} ${JSON.stringify(schemas)}`,
  }
}

// Ways the copy used to offer a domain: a plan entitlement, a deployment
// caveat that still implies availability, or setup steps for a host that
// does not exist.
const domainOffer = /זכאות לדומיין|בכפוף לזמינות בפריסה|דומיין מותאם מ-Basic|דומיין משלכם מ-Basic|דומיין מ-Basic|דומיין מותאם זמין|CNAME|cname\.formy|Punycode|25 דומיינים|TLS 1\.3/

const pages = [
  { name: 'features index', component: FeaturesIndex, path: '/features' },
  { name: 'appointment-booking', component: AppointmentBooking, path: '/features/appointment-booking' },
  { name: 'conditional-logic', component: ConditionalLogic, path: '/features/conditional-logic' },
  { name: 'quiz-builder', component: QuizBuilder, path: '/features/quiz-builder' },
  { name: 'form-templates', component: FormTemplates, path: '/features/form-templates' },
  { name: 'embed-forms', component: EmbedForms, path: '/features/embed-forms' },
  { name: 'file-upload', component: FileUpload, path: '/features/file-upload' },
  { name: 'digital-signature', component: DigitalSignature, path: '/features/digital-signature' },
  { name: 'qr-code-forms', component: QrCodeForms, path: '/features/qr-code-forms' },
  { name: 'white-label', component: WhiteLabel, path: '/features/white-label' },
]

beforeEach(() => setDomainsFlag(false))
afterEach(() => {
  useState<Record<string, unknown>>('featureFlags', () => ({})).value = {}
})

const expectFaqSchemaVisible = (schemas: Record<string, any>[], bodyText: string) => {
  const faq = schemas.find(schema => schema['@type'] === 'FAQPage')
  if (!faq) return
  expect(faq.mainEntity.length).toBeGreaterThan(0)
  for (const item of faq.mainEntity) {
    expect(bodyText).toContain(squash(item.name))
    expect(bodyText).toContain(squash(item.acceptedAnswer.text))
  }
}

describe('custom-domain copy follows the custom_domains flag', () => {
  it.each(pages)('$name offers no domain while the flag is off', async ({ component, path }) => {
    const { bodyText, machineText, schemas } = await renderPage(component, path)
    expect(bodyText).not.toMatch(domainOffer)
    expect(machineText).not.toMatch(domainOffer)
    expectFaqSchemaVisible(schemas, bodyText)
  })

  it.each(pages)('$name brings the domain entitlement back when the flag is on', async ({ component, path }) => {
    setDomainsFlag(true)
    const { bodyText, schemas } = await renderPage(component, path)
    expect(bodyText).toMatch(/דומיין/)
    expect(bodyText).toMatch(/בכפוף לזמינות בפריסה|כשהיכולת זמינה בשירות/)
    expectFaqSchemaVisible(schemas, bodyText)
  })

  it('form-branding reports the live availability in both states', async () => {
    const off = await renderPage(FormBranding, '/features/form-branding')
    expect(off.bodyText).toContain('חיבור דומיין לקוח אינו זמין כעת בשירות המתארח')
    expect(off.bodyText).not.toContain('השירות מדווח שחיבור דומיין לקוח מופעל')
    expectFaqSchemaVisible(off.schemas, off.bodyText)

    setDomainsFlag(true)
    const on = await renderPage(FormBranding, '/features/form-branding')
    expect(on.bodyText).toContain('השירות מדווח שחיבור דומיין לקוח מופעל')
    expect(on.bodyText).not.toContain('אינו זמין כעת בשירות המתארח')
    expect(on.machineText).not.toContain('אינו זמין כעת בשירות המתארח')
    expectFaqSchemaVisible(on.schemas, on.bodyText)
  })
})

describe('white-label without a domain', () => {
  it('drops the domain section, its nav anchor and its setup step', async () => {
    const { body, bodyText, schemas } = await renderPage(WhiteLabel, '/features/white-label')
    expect(body.getElementById('custom-domain')).toBeNull()
    for (const anchor of body.querySelectorAll('a[href^="#"]')) {
      expect(body.getElementById(anchor.getAttribute('href')!.slice(1))).not.toBeNull()
    }
    expect(bodyText).not.toContain('כשהיכולת זמינה בשירות')
    expect(bodyText).toContain('הסרת המיתוג של Formy מ-Lite')

    const steps = [...body.querySelectorAll('#setup ol > li')]
    expect(steps).toHaveLength(4)
    expect(body.querySelector('#setup ol')?.classList.contains('lg:grid-cols-4')).toBe(true)
    const howTo = schemas.find(schema => schema['@type'] === 'HowTo')!
    expect(howTo.totalTime).toBeUndefined()
    expect(howTo.description).toContain('תהליך 4 שלבים')
    expect(howTo.step.map((step: any) => [step.name, step.text])).toEqual(
      steps.map(step => [squash(step.querySelector('h3')?.textContent), squash(step.querySelector('p')?.textContent)]),
    )

    const capabilityCards = body.querySelectorAll('#capabilities > div > ul > li')
    const itemList = schemas.find(schema => schema['@id'] === 'https://formy.co.il/features/white-label#capabilities')!
    expect(itemList.numberOfItems).toBe(capabilityCards.length)
    expect(itemList.itemListElement.map((item: any) => item.name)).not.toContain('דומיין מותאם (Custom Domain)')
  })

  it('restores the domain section and the DNS step when the flag is on', async () => {
    setDomainsFlag(true)
    const { body, schemas } = await renderPage(WhiteLabel, '/features/white-label')
    expect(body.getElementById('custom-domain')).not.toBeNull()
    expect(body.querySelector('a[href="#custom-domain"]')).not.toBeNull()
    expect(body.querySelectorAll('#setup ol > li')).toHaveLength(5)
    const howTo = schemas.find(schema => schema['@type'] === 'HowTo')!
    expect(howTo.step).toHaveLength(5)
    expect(howTo.totalTime).toBeUndefined()
    expect(body.body.textContent).not.toMatch(/CNAME|cname\.formy|Punycode|25 דומיינים|TLS 1\.3/)
  })

  it('makes no offer in its structured data, since the page states no price', async () => {
    const { bodyText, schemas } = await renderPage(WhiteLabel, '/features/white-label')
    expect(bodyText).not.toMatch(/₪\s*\d/)
    const software = schemas.find(schema => schema['@type'] === 'SoftwareApplication')!
    expect(software.name).toBe('Formy')
    expect(software).not.toHaveProperty('offers')
  })
})
