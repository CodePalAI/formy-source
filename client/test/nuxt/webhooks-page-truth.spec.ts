import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, type PropType } from 'vue'
import { enableAutoUnmount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import WebhooksPage from '../../pages/features/webhooks.vue'
enableAutoUnmount(afterEach)

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => false),
  isLocalActorMode: computed(() => false),
}))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => ({ path: '/features/webhooks' }))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

type LinkTarget = string | { name?: string, path?: string, query?: Record<string, string> }

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const path = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    return h('a', { href: path }, slots.default?.())
  },
})

async function renderPage() {
  const head = createHead()
  const html = await renderToString(WebhooksPage, {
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

const source = (path: string) => readFileSync(resolve(process.cwd(), '..', path), 'utf8')
const deliveryJob = source('api/app/Jobs/Integrations/DeliverWebhookJob.php')
const webhookHandler = source('api/app/Integrations/Handlers/WebhookIntegration.php')
const payloadBuilder = source('api/app/Integrations/Handlers/AbstractIntegrationHandler.php')
const attributionSource = source('api/app/Service/Forms/SubmissionAttribution.php')

const phpConstant = (php: string, name: string) => {
  const match = php.match(new RegExp(`const ${name} = ([^;]+);`))
  if (!match) throw new Error(`${name} not found`)
  return match[1].trim()
}
const phpInts = (php: string, name: string) => phpConstant(php, name).replace(/[[\]\s]/g, '').split(',').map(Number)
const phpString = (php: string, name: string) => phpConstant(php, name).replace(/^'|'$/g, '')
const text = (node: Element | Document | null | undefined) => (node?.textContent || '').replace(/\s+/g, ' ').trim()

const hebrewDelay = (seconds: number) => {
  if (seconds === 0) return 'מיד'
  if (seconds < 60) return `אחרי ${seconds} שניות`
  if (seconds < 3600) return `אחרי ${seconds / 60} דקות`
  if (seconds === 3600) return 'אחרי שעה'
  return `אחרי ${seconds / 3600} שעות`
}

describe('webhooks feature page public claim contract', () => {
  it('promises nothing the webhook does not do', async () => {
    const { body } = await renderPage()
    expect(body.querySelectorAll('h1')).toHaveLength(1)
    const page = text(body.body)
    expect(page).not.toMatch(/Dead Letter|DLQ|Send test event|PayPal|פחות משנייה|form\.submission\.deleted|charset=utf-8|לחיצה אחת|slug אנגלי|כ-Secret/)
    expect(page).toContain('אין כרגע כפתור לשליחה חוזרת ידנית')
    expect(page).toContain('אין כרגע כפתור לשליחת אירוע בדיקה מתוך Formy')
    expect(page).toContain('אנחנו לא מפרסמים רשימה קבועה של כתובות IP')
    expect(page).toContain('אין כרגע אירוע למחיקת תגובה')
  })

  it('publishes the retry schedule, timeout and retryable statuses the delivery job uses', async () => {
    const { body } = await renderPage()
    const schedule = phpInts(deliveryJob, 'ATTEMPT_SCHEDULE')
    const rows = [...body.querySelectorAll('#reliability ol li')]
    expect(rows.map(row => text(row.querySelectorAll('span')[1]))).toEqual(schedule.map(hebrewDelay))
    expect(rows.map(row => text(row.querySelectorAll('span')[0]))).toEqual(schedule.map((_, index) => `ניסיון ${index + 1}`))

    const reliability = text(body.querySelector('#reliability'))
    for (const status of phpInts(deliveryJob, 'RETRYABLE_STATUSES')) expect(reliability).toContain(String(status))
    expect(reliability).toContain(`${phpConstant(webhookHandler, 'DELIVERY_TIMEOUT_SECONDS')} שניות`)
    expect(text(body.body)).toContain(`עד ${schedule.length} ניסיונות`)
  })

  it('documents the events, headers and limits the handler actually enforces', async () => {
    const { body } = await renderPage()
    const created = phpString(webhookHandler, 'EVENT_SUBMISSION_CREATED')
    const updated = phpString(webhookHandler, 'EVENT_SUBMISSION_UPDATED')
    expect([...body.querySelectorAll('#events h3')].map(text)).toEqual([created, updated])
    expect([...body.querySelectorAll('#payload article h3')].map(text))
      .toEqual(['X-Formy-Signature', 'X-Formy-Event', 'X-Formy-Delivery', 'User-Agent'])
    for (const header of ['X-Formy-Signature', 'X-Formy-Event', 'X-Formy-Delivery']) {
      expect(webhookHandler).toMatch(new RegExp(`'${header}'(?:\\s*=>|\\]\\s*=)`))
    }
    expect(webhookHandler).toContain("'t=%d,v1=%s'")

    const hero = body.querySelector('section[aria-labelledby="wh-hero-heading"] pre code')?.textContent || ''
    expect(hero).toContain(`User-Agent: ${phpString(webhookHandler, 'USER_AGENT')}`)
    expect(hero).toContain(`X-Formy-Event: ${created}`)
    expect(hero).toContain('Content-Type: application/json\n')

    expect(webhookHandler).toContain("'webhook_secret' => 'nullable|string|min:12'")
    expect(text(body.body)).toContain('סוד של 12 תווים לפחות')
    expect(webhookHandler).toContain('count($value) > 10')
    expect(text(body.body)).toContain('עד 10 כותרות')
  })

  it('shows a hero request built from the payload keys the handler sends', async () => {
    const { body } = await renderPage()
    const hero = body.querySelector('section[aria-labelledby="wh-hero-heading"] pre code')?.textContent || ''
    const payload = JSON.parse(hero.slice(hero.indexOf('{')))
    for (const key of Object.keys(payload)) expect(payloadBuilder).toMatch(new RegExp(`'${key}'(?:\\s*=>|\\])`))
    for (const answer of Object.values(payload.data) as Record<string, unknown>[]) {
      expect(Object.keys(answer)).toEqual(['value', 'name', 'type'])
    }
    for (const key of ['value', 'name', 'type']) expect(payloadBuilder).toContain(`'${key}' => $field['${key}']`)
    const attribution = attributionSource.slice(attributionSource.indexOf('PARAMETERS = ['))
    for (const parameter of Object.keys(payload.attribution)) expect(attribution).toContain(`'${parameter}'`)
  })

  it('keeps the in-page navigation and structured data in step with the page', async () => {
    const { body, metadata, schemas } = await renderPage()
    const anchors = [...body.querySelectorAll('nav[aria-label="ניווט פנים-עמוד"] a')]
    expect(anchors.length).toBeGreaterThan(0)
    for (const link of anchors) expect(body.querySelector(link.getAttribute('href')!)).not.toBeNull()

    const schema = (type: string) => schemas.find(entry => entry['@type'] === type)
    expect(schema('FAQPage')?.mainEntity).toHaveLength(body.querySelectorAll('#faq details').length)
    expect(schema('HowTo')?.step).toHaveLength(body.querySelectorAll('#workflow ol > li').length)
    expect(schema('WebPage')?.headline).toBe(text(body.querySelector('h1')).replace(/ — בעברית, עם חתימה מאומתת$/, ''))

    const description = metadata.querySelector('meta[name="description"]')?.getAttribute('content') || ''
    expect(description.length).toBeGreaterThan(0)
    expect(description.length).toBeLessThanOrEqual(160)
  })
})
