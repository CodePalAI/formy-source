import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type Component, type PropType } from 'vue'
import { mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { useState } from '#app'
import AgencyPage from '../../pages/solutions/[slug].vue'
import BrandingPage from '../../pages/features/form-branding.vue'
import DomainPage from '../../pages/features/custom-domain.vue'
import { getSolutionPage } from '../../data/seo/solution-pages.js'

const route = vi.hoisted(() => ({ path: '/solutions/agency-forms', params: { slug: 'agency-forms' } }))
const actor = vi.hoisted(() => ({ authenticated: false, local: false, selfHosted: false, registration: false }))
mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => actor.local),
}))
mockNuxtImport('useFeatureFlag', () => (name: string) => {
  if (name === 'self_hosted') return actor.selfHosted
  if (name === 'allow_public_registration') return actor.registration
  return false
})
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
    const query = typeof target === 'object' && target.query ? `?${new URLSearchParams(target.query)}` : ''
    return h('a', { href: path + query }, slots.default?.())
  },
})
const stubs = { NuxtLink: LinkStub, UIcon: true }
const wrappers: ReturnType<typeof mount>[] = []
const agency = getSolutionPage('agency-forms')
const unavailable = 'חיבור דומיין לקוח אינו זמין כעת בשירות המתארח'
const domainUnavailable = 'חיבור דומיין מותאם אינו זמין בשירות הזה'
const pages = [
  { name: 'agency', component: AgencyPage, path: '/solutions/agency-forms', title: agency.metaTitle },
  { name: 'branding', component: BrandingPage, path: '/features/form-branding', title: 'מיתוג טפסים בעברית | התאמת צבע, פונט ולוגו לטופס — Formy' },
  { name: 'domain', component: DomainPage, path: '/features/custom-domain', title: 'דומיין מותאם לטפסים — זמינות ותנאי חיבור | Formy' },
]

async function renderPage(component: Component, path: string) {
  route.path = path
  const head = createHead()
  const html = await renderToString(component, { global: { stubs, plugins: [head] } })
  const body = new DOMParser().parseFromString(html, 'text/html')
  const { headTags } = await renderSSRHead(head)
  const metadata = new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html')
  const schemas: Record<string, unknown>[] = [...metadata.querySelectorAll('script[type="application/ld+json"]')]
    .map(script => JSON.parse(script.textContent || '{}'))
  const meta = (name: string) => metadata.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')
  return { body, metadata, schemas, meta }
}
const text = (node: Element | null) => node?.textContent?.trim() || ''

beforeEach(() => {
  Object.assign(actor, { authenticated: false, local: false, selfHosted: false, registration: false })
  route.path = '/solutions/agency-forms'
  useState<Record<string, unknown>>('featureFlags', () => ({})).value = { custom_domains: false }
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  useState<Record<string, unknown>>('featureFlags', () => ({})).value = {}
})

describe('agency and branding SSR claims, not delivery or privacy acceptance', () => {
  it.each(pages)('$name keeps metadata, self-canonical and visible FAQ/workflow in agreement', async ({ component, path, title, name }) => {
    const { body, metadata, meta, schemas } = await renderPage(component, path)
    expect(body.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(metadata.title).toBe(title)
    expect(meta('og:title')).toBe(title)
    expect(meta('twitter:title')).toBe(title)
    expect(meta('og:description')).toBe(meta('description'))
    expect(meta('twitter:description')).toBe(meta('description'))
    expect(meta('og:image')).toBe('https://formy.co.il/img/social-preview.jpg')
    expect(meta('twitter:image')).toBe(meta('og:image'))
    expect(meta('og:image:alt')).toContain({
      agency: 'תמונת שיתוף כללית',
      branding: 'תצוגה כללית',
      domain: 'תמונת שיתוף כללית, לא הוכחה לחיבור דומיין',
    }[name])
    expect(metadata.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(metadata.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://formy.co.il${path}`)
    expect(meta('robots') || '').not.toMatch(/noindex|none/)
    expect(schemas.find(schema => schema['@type'] === 'WebPage')).toMatchObject({
      headline: text(body.querySelector('h1')), name: title, description: meta('description'),
    })
    expect(body.body.textContent).toContain(name === 'domain' ? domainUnavailable : unavailable)
    expect(body.body.textContent).toContain('קישורי פרטיות ודיווח נשארים')
    const faq = schemas.find(schema => schema['@type'] === 'FAQPage')
    expect(faq?.mainEntity).toEqual([...body.querySelectorAll('details')].map(detail => ({
      '@type': 'Question', name: text(detail.querySelector('summary')),
      acceptedAnswer: { '@type': 'Answer', text: text(detail.querySelector('p')) },
    })))
    const workflow = name === 'agency'
      ? [...body.querySelectorAll('section')].find(section => text(section.querySelector('h2')) === agency.workflow.title)!
      : body.querySelector('#workflow')!
    const steps = [...workflow.querySelectorAll('ol > li')]
    expect(steps).toHaveLength(4)
    expect(schemas.find(schema => schema['@type'] === 'HowTo')?.step).toEqual(steps.map((step, index) => ({
      '@type': 'HowToStep', position: index + 1,
      name: text(step.querySelector('h3')), text: text(step.querySelector('p')),
      ...(name === 'agency' ? {} : { url: `https://formy.co.il${path}#workflow` }),
    })))
    expect(JSON.stringify(schemas)).not.toMatch(/InStock|OfferCatalog|"offers":|"totalTime":|SSL אוטומטי|"White Label מלא"/)
    if (name !== 'agency') {
      expect(meta('description')).toContain(name === 'domain' ? domainUnavailable : 'אינו זמין כעת בשירות המתארח')
      for (const anchor of body.querySelectorAll('a[href^="#"]')) {
        expect(body.getElementById(anchor.getAttribute('href')!.slice(1))).not.toBeNull()
      }
    }
  })

  it('renders every need/catalog/limitation row and useful optional intake through the existing solution renderer', async () => {
    const { body } = await renderPage(AgencyPage, '/solutions/agency-forms')
    const rows = [...body.querySelectorAll('tbody tr')].map(row => [...row.children].map(cell => text(cell)))
    expect(rows).toEqual(agency.comparison.rows.map(row => [row.label, row.before, row.after]))
    expect(body.querySelector('table')?.classList.contains('text-start')).toBe(true)
    expect(body.body.textContent).toContain('טפסים והגשות ללא חתימה הם ללא הגבלה גם בחינם')
    expect(body.body.textContent).toContain('שמירת ההצעה אינה אישור הלקוח')
    expect(body.body.textContent).toContain('תפקיד צפייה בלבד אינו מגביל אותם לרשומה של לקוח אחד')
    expect(body.querySelector('a[href="/templates/customer-onboarding-form-template"]')).not.toBeNull()
    expect(body.querySelector('a[href="/templates/price-quote-form-template"]')).not.toBeNull()
    expect(body.querySelector('a[href="/features/form-branding"]')).not.toBeNull()
    expect(body.querySelector('a[href="/features/custom-domain"]')).not.toBeNull()
    expect(body.querySelector('a[href="/register?ref=solution_agency-forms"]')).not.toBeNull()
    expect(body.querySelector('a[href="/register?ref=solution_agency-forms_bottom"]')).not.toBeNull()
  })

  it('renders conditional documentation examples rather than deployment values or a service offer', async () => {
    const { body, schemas } = await renderPage(DomainPage, '/features/custom-domain')
    expect(text(body.querySelector('[aria-labelledby="cd-hero-heading"]'))).toContain(domainUnavailable)
    const dns = body.querySelector('#dns')!
    expect(text(dns.querySelector('h2'))).toBe('מילון שדות DNS — דוגמה מותנית, לא ערכי חיבור לשירות')
    expect(dns.querySelector('table')?.classList.contains('text-start')).toBe(true)
    expect([...dns.querySelectorAll('tbody tr')].map(row => text(row.children[1]))).toEqual(['CNAME', 'forms', 'target.example.com', '3600', 'DNS only'])
    expect(dns.querySelectorAll('td[dir="ltr"]')).toHaveLength(5)
    expect(text(dns)).toContain('אין להעתיק את הדוגמאות כהגדרות Formy')
    expect(text(dns)).toContain('הוא אינו יעד חיבור של Formy')
    expect(text(dns)).toContain('לא זמן עד להפעלה')
    expect(body.body.textContent).not.toMatch(/cname\.formy\.co\.il|Let's Encrypt|TLS 1\.3|60 יום|InStock/)
    expect(schemas.find(schema => schema['@type'] === 'Service')).toBeUndefined()
    expect(schemas.find(schema => schema['@type'] === 'WebPage')?.mainEntity).toEqual({
      '@id': 'https://formy.co.il/features/custom-domain#capabilities-list',
    })
  })

  it('bounds branding by form and treats notification, signing mail and PDFs separately', async () => {
    const { body } = await renderPage(BrandingPage, '/features/form-branding')
    expect(body.body.textContent).toContain('עם מיתוג ארגוני (מלייט), העותק מתחיל במיתוג של הארגון')
    expect(body.body.textContent).toContain('הסרת קרדיט שיווקי מלייט')
    expect(body.body.textContent).toContain('עיצוב התראות הגשה מלייט')
    expect(body.body.textContent).toContain('SMTP מותאם מפרו')
    expect(body.body.textContent).toContain('הזמנות חתימה ומיילי סיום אינם משתמשים באותן הגדרות')
    expect(body.body.textContent).toContain('אין הבטחת מסירה')
    expect(body.body.textContent).toContain('הגדרות הסרת הקרדיט אינן מתג למיתוג PDF')
    expect(body.body.textContent).not.toMatch(/כל סימן של Formy יורד|White Label מלא|כל טופס חדש מקבל אוטומטית|שמבטיחה ש-Gmail/)
  })

  it.each([
    { name: 'anonymous', authenticated: false, local: false, selfHosted: false, registration: false, destination: 'register' },
    { name: 'authenticated', authenticated: true, local: false, selfHosted: false, registration: false, destination: 'forms-create' },
    { name: 'local actor', authenticated: false, local: true, selfHosted: true, registration: false, destination: 'forms-create' },
    { name: 'closed self-hosted', authenticated: false, local: false, selfHosted: true, registration: false, destination: 'login' },
    { name: 'open self-hosted', authenticated: false, local: false, selfHosted: true, registration: true, destination: 'register' },
  ])('preserves $name feature CTA actors, refs and secondary handoffs', async (mode) => {
    Object.assign(actor, mode)
    for (const [component, ref, secondary] of [
      [DomainPage, 'features_custom_domain', 'pricing'],
      [BrandingPage, 'features_form_branding', 'templates'],
    ] as const) {
      const wrapper = mount(component, { global: { stubs, plugins: [createHead()] } })
      wrappers.push(wrapper)
      await nextTick()
      const targets = wrapper.findAllComponents(LinkStub).map(link => link.props('to'))
      expect(targets).toContainEqual({ name: mode.destination, query: { ref } })
      expect(targets).toContainEqual({ name: mode.destination, query: { ref: `${ref}_final` } })
      expect(targets).toContainEqual({ name: secondary, state: { ref } })
      expect(targets).toContainEqual({ name: 'pricing', state: { ref: `${ref}_final` } })
      if (component === DomainPage && mode.destination === 'forms-create') {
        expect(wrapper.text()).toContain('יצירת טופס בקישור הרגיל')
      }
    }
  })
})
