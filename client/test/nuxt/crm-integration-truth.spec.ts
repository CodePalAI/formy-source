import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type PropType } from 'vue'
import { enableAutoUnmount, mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import CrmPage from '../../pages/features/crm-integration.vue'
import integrations from '../../../api/resources/data/forms/integrations.json'
enableAutoUnmount(afterEach)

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
mockNuxtImport('useRoute', () => () => ({ path: '/features/crm-integration' }))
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
    return h('a', {
      href: path + query,
      'data-state-ref': typeof target === 'object' ? target.state?.ref : undefined,
    }, slots.default?.())
  },
})

async function renderPage() {
  const head = createHead()
  const html = await renderToString(CrmPage, {
    global: { stubs: { NuxtLink: LinkStub, UIcon: true }, plugins: [head] },
  })
  const { headTags } = await renderSSRHead(head)
  const metadata = new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html')
  return {
    body: new DOMParser().parseFromString(html, 'text/html'),
    metadata,
    schemas: [...metadata.querySelectorAll('script[type="application/ld+json"]')].map(script => JSON.parse(script.textContent || '{}')),
  }
}

beforeEach(() => {
  Object.assign(actor, { authenticated: false, local: false, selfHosted: false, registration: false })
})

describe('CRM integration public claim contract', () => {
  it('renders external configuration rather than a native CRM product or connected demo', async () => {
    const { body } = await renderPage()
    expect(body.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(body.querySelectorAll('h1')).toHaveLength(1)
    expect(body.querySelector('h1')?.textContent?.trim()).toBe('חיבור טופס ל-CRM דרך Make או Webhook')
    expect(body.body.textContent).toContain('אין ב-Formy חיבור CRM מובנה ל-HubSpot, Salesforce, Pipedrive, Zoho או monday')
    expect(body.body.textContent).toContain('אין כאן חיבור CRM מובנה או הדגמה מחוברת')
    expect(body.body.textContent).toContain('אין מסך OAuth או מיפוי שדות ייעודי עבורם ב-Formy')
    expect(body.body.textContent).toContain('לא חיבור מובנה לטופסי Facebook Lead Ads')
    expect(body.body.textContent).toContain('הצלחת HTTP אינה הוכחת שמירה שמישה ב-CRM')
    expect(body.body.textContent).toContain('לפני ניסיון נוסף בדקו מה נשמר')
    expect(body.body.textContent).toContain('אין הבטחת Replay או שליחה בדיוק פעם אחת')
    expect(body.body.textContent).not.toMatch(/X-Formy-Signature|AES-256|תואמת חוק|15 דקות|בשנייה/)
  })

  it('keeps all existing section anchors reachable and links to the existing lead solution', async () => {
    const { body } = await renderPage()
    const anchors = [...body.querySelectorAll('nav[aria-label="ניווט פנים-עמוד"] a')]
    expect(anchors.map(link => link.getAttribute('href'))).toEqual([
      '#overview', '#crms', '#mapping', '#attribution', '#bi', '#methods',
      '#workflow', '#use-cases', '#routing', '#security', '#comparison', '#faq',
    ])
    for (const link of anchors) {
      expect(body.querySelector(link.getAttribute('href')!)).not.toBeNull()
    }
    expect(body.querySelector('a[href="/solutions/lead-generation-forms"]')).not.toBeNull()
    expect(body.querySelector('a[href="https://apps.make.com/hubspotcrm"]')).not.toBeNull()
    expect(body.querySelector('#mapping table')).not.toBeNull()
    expect(body.querySelector('#comparison table')).not.toBeNull()
  })

  it('uses real handler field names and the optional signature header in a labeled synthetic excerpt', async () => {
    const { body } = await renderPage()
    const example = body.querySelector('#methods code')?.textContent || ''
    const payload = JSON.parse(example.slice(example.indexOf('{')))
    expect(Object.keys(payload)).toEqual(['form_id', 'form_title', 'form_slug', 'submission_id', 'data', 'attribution'])
    expect(payload.data.email).toEqual({ value: 'demo@example.test', name: 'אימייל', type: 'email' })
    expect(payload.data.need.type).toBe('text')
    expect(payload.attribution).toEqual({ utm_source: 'example', utm_medium: 'email', utm_campaign: 'synthetic-demo' })
    expect(example).toContain('X-Webhook-Signature: sha256=')
    expect(body.querySelector('#methods figcaption')?.textContent).toContain('שדות מתוך Webhook גנרי')
    expect(body.querySelector('#methods figcaption')?.textContent).toContain('רק אם הוגדר סוד')
    expect(body.querySelector('#methods figcaption')?.textContent).toContain('submission ו-message הישנים')

    // This guards the documented wire shape, not provider delivery or readback.
    const handler = readFileSync(resolve(process.cwd(), '../api/app/Integrations/Handlers/AbstractIntegrationHandler.php'), 'utf8')
    const webhook = readFileSync(resolve(process.cwd(), '../api/app/Integrations/Handlers/WebhookIntegration.php'), 'utf8')
    for (const key of Object.keys(payload)) expect(handler).toMatch(new RegExp(`'${key}'(?:\\s*=>|\\])`))
    for (const key of ['value', 'name', 'type']) expect(handler).toContain(`'${key}' => $field['${key}']`)
    expect(webhook).toContain("$headers['X-Webhook-Signature'] = $signature")
    expect(webhook).toContain("return 'sha256=' . hash_hmac('sha256', $payload, $secret)")
  })

  it('keeps each connector entitlement separate from paid recipients and provider costs', async () => {
    const { body } = await renderPage()
    for (const id of ['webhook', 'make', 'google_sheets', 'email', 'zapier', 'n8n'] as const) {
      expect(integrations[id].required_tier).toBe('free')
    }
    expect(integrations.zapier.deployment_flag).toBe('services.zapier.enabled')
    expect(integrations.slack.required_tier).toBe('basic')
    expect(body.body.textContent).toContain('Webhook, Make ו-Google Sheets כלולים ב-Free')
    expect(body.body.textContent).toContain('טפסים ותגובות ללא חתימה ללא הגבלה')
    expect(body.querySelector('#comparison tbody tr:first-child td')?.textContent?.trim())
      .toBe('טפסים ותגובות ללא חתימה ללא הגבלה גם ב-Free')
    expect(body.body.textContent).toContain('התראה לכתובת שלכם יכולה להספיק בלי שדרוג')
    expect(body.body.textContent).toContain('Free: חיבור מייל אחד לטופס, לכתובת המשתמש שמגדיר אותו')
    expect(body.body.textContent).toContain('מייל למשיב או לנמען אחר זמין במסלול Lite ומעלה')
    expect(body.body.textContent).toContain('האוטומציה וה-CRM עשויים לגבות תשלום ולהגביל שימוש בנפרד')
    expect(body.body.textContent).toContain('בצד של Formy מתחברים אליהם דרך התראת Webhook, שזמינה בכל המסלולים')
  })

  it('aligns SSR metadata and FAQ with the page without unsupported product, price or timed schemas', async () => {
    const { body, metadata, schemas } = await renderPage()
    const meta = (name: string) => metadata.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')
    expect(metadata.title).toBe('חיבור טפסים ל-CRM דרך Make ו-Webhook שלכם | Formy')
    expect(meta('description')).toContain('מיפוי לפי מזהי שדות')
    expect(meta('description')).toContain('שירותים חיצוניים עשויים לעלות בנפרד')
    expect(meta('og:title')).toBe(metadata.title)
    expect(meta('twitter:title')).toBe(metadata.title)
    expect(meta('og:description')).toBe(meta('description'))
    expect(meta('robots') || '').not.toMatch(/noindex|none/)
    expect(metadata.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(metadata.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://formy.co.il/features/crm-integration')
    expect(schemas.find(schema => schema['@type'] === 'WebPage')?.headline).toBe(body.querySelector('h1')?.textContent?.trim())
    expect(schemas.find(schema => schema['@type'] === 'BreadcrumbList')).toBeDefined()
    const visibleFaqs = [...body.querySelectorAll('#faq details')].map(item => ({
      '@type': 'Question',
      name: item.querySelector('summary span')?.textContent?.trim(),
      acceptedAnswer: { '@type': 'Answer', text: item.querySelector('p')?.textContent?.trim() },
    }))
    expect(schemas.find(schema => schema['@type'] === 'FAQPage')?.mainEntity).toEqual(visibleFaqs)
    expect(visibleFaqs).toHaveLength(14)
    for (const type of ['Service', 'SoftwareApplication', 'OfferCatalog', 'Offer', 'HowTo', 'ItemList']) {
      expect(schemas.some(schema => schema['@type'] === type)).toBe(false)
    }
    expect(JSON.stringify(schemas)).not.toMatch(/"offers"|"totalTime"|"featureList"|#software/)
  })

  it.each([
    { name: 'anonymous', authenticated: false, local: false, selfHosted: false, registration: false, destination: 'register' },
    { name: 'authenticated', authenticated: true, local: false, selfHosted: false, registration: false, destination: 'forms-create' },
    { name: 'local actor', authenticated: false, local: true, selfHosted: true, registration: false, destination: 'forms-create' },
    { name: 'closed self-hosted registration', authenticated: false, local: false, selfHosted: true, registration: false, destination: 'login' },
    { name: 'open self-hosted registration', authenticated: false, local: false, selfHosted: true, registration: true, destination: 'register' },
  ])('preserves $name primary destinations and refs', async (mode) => {
    Object.assign(actor, mode)
    const { body: ssrBody } = await renderPage()
    const ssrDestination = mode.local ? 'forms-create' : mode.selfHosted && !mode.registration ? 'login' : 'register'
    for (const ref of ['features_crm_integration', 'features_crm_integration_final']) {
      expect(ssrBody.querySelector(`a[href="/${ssrDestination}?ref=${ref}"]`)).not.toBeNull()
    }
    const wrapper = mount(CrmPage, {
      global: { stubs: { NuxtLink: LinkStub, UIcon: true }, plugins: [createHead()] },
    })
    await nextTick()
    const body = wrapper.element
    expect(body.querySelector(`a[href="/${mode.destination}?ref=features_crm_integration"]`)).not.toBeNull()
    expect(body.querySelector(`a[href="/${mode.destination}?ref=features_crm_integration_final"]`)).not.toBeNull()
    expect(body.querySelector('a[href="/integrations"][data-state-ref="features_crm_integration"]')).not.toBeNull()
    expect(body.querySelector('a[href="/pricing"][data-state-ref="features_crm_integration_final"]')).not.toBeNull()
    for (const path of ['integrations', 'templates', 'pricing']) {
      expect(body.querySelector(`a[href="/${path}"][data-state-ref="features_crm_integration_related"]`)).not.toBeNull()
    }
  })
})
