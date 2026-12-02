import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type PropType } from 'vue'
import { mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { createHead as createClientHead, renderDOMHead } from '@unhead/vue/client'
import { useState } from '#app'
import DomainPage from '../../pages/features/custom-domain.vue'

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
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => ({ path: '/features/custom-domain', query: {} }))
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

const stubs = { NuxtLink: LinkStub, UIcon: true }
const wrappers: ReturnType<typeof mount>[] = []
const canonical = 'https://formy.co.il/features/custom-domain'
const heading = 'דומיין מותאם לטפסים — זמינות ותנאי חיבור'
const statuses = {
  unknown: 'זמינות חיבור הדומיין טרם אושרה',
  disabled: 'חיבור דומיין מותאם אינו זמין בשירות הזה',
  enabled: 'השירות מדווח שחיבור דומיין מותאם מופעל',
}
const actorModes = [
  { name: 'anonymous', authenticated: false, local: false, selfHosted: false, registration: false, destination: 'register' },
  { name: 'authenticated', authenticated: true, local: false, selfHosted: false, registration: false, destination: 'forms-create' },
  { name: 'local actor', authenticated: false, local: true, selfHosted: true, registration: false, destination: 'forms-create' },
  { name: 'closed registration', authenticated: false, local: false, selfHosted: true, registration: false, destination: 'login' },
  { name: 'open registration', authenticated: false, local: false, selfHosted: true, registration: true, destination: 'register' },
]

function setFlags(customDomains: unknown, extra: Record<string, unknown> = {}) {
  useState<Record<string, unknown>>('featureFlags', () => ({})).value = {
    self_hosted: actor.selfHosted,
    allow_public_registration: actor.registration,
    ...(customDomains === undefined ? {} : { custom_domains: customDomains }),
    ...extra,
  }
}

function parseHtml(html: string) {
  return new DOMParser().parseFromString(html, 'text/html')
}

function readSchemas(metadata: Document) {
  const schemas: Record<string, unknown>[] = [...metadata.querySelectorAll('script[type="application/ld+json"]')]
    .map(script => JSON.parse(script.textContent || '{}'))
  return { metadata, schemas }
}

async function readMetadata(head: ReturnType<typeof createHead>) {
  const { headTags } = await renderSSRHead(head)
  return readSchemas(parseHtml(`<html><head>${headTags}</head><body></body></html>`))
}

function mountPage() {
  const metadata = document.implementation.createHTMLDocument()
  const head = createClientHead({ document: metadata })
  const wrapper = mount(DomainPage, { global: { stubs, plugins: [head] } })
  wrappers.push(wrapper)
  return { head, wrapper, metadata }
}

async function renderPage() {
  const head = createHead()
  const html = await renderToString(DomainPage, { global: { stubs, plugins: [head] } })
  return { body: parseHtml(html), ...await readMetadata(head) }
}

function schemaOf(schemas: Record<string, unknown>[], type: string) {
  const schema = schemas.find(item => item['@type'] === type)
  if (!schema) throw new Error(`Missing ${type} schema`)
  return schema
}

function assertClaimParity(
  body: Document,
  metadata: Document,
  schemas: Record<string, unknown>[],
  capability: unknown,
) {
  const expectedStatus = capability === true ? statuses.enabled : capability === false ? statuses.disabled : statuses.unknown
  const status = body.querySelector('[role="status"]')
  expect(status?.textContent?.trim()).toBe(expectedStatus)
  expect(status?.getAttribute('aria-live')).toBe('polite')
  for (const other of Object.values(statuses).filter(value => value !== expectedStatus)) {
    expect(body.body.textContent).not.toContain(other)
    expect(metadata.head.textContent).not.toContain(other)
  }
  const meta = (name: string) => metadata.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')
  expect(metadata.title).toBe(`${heading} | Formy`)
  expect(meta('description')).toContain(expectedStatus)
  expect(meta('description')).toBe(body.querySelector('#faq details p')?.textContent?.trim())
  expect(meta('og:description')).toBe(meta('description'))
  expect(meta('twitter:description')).toBe(meta('description'))
  expect(meta('og:title')).toBe(metadata.title)
  expect(meta('twitter:title')).toBe(metadata.title)
  expect(meta('og:url')).toBe(canonical)
  expect(metadata.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
  expect(metadata.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(canonical)
  // Out of the index since 26 Nov 2026 (NOINDEXED_MARKETING_PAGES, the owner's sweep item 9), whatever the capability.
  expect(meta('robots')).toBe('noindex, follow')
  expect(meta('og:locale')).toBe('he_IL')
  expect(meta('og:image')).toBe('https://formy.co.il/img/social-preview.jpg')
  expect(meta('twitter:image')).toBe(meta('og:image'))
  expect(meta('og:image:alt')).toContain('לא הוכחה לחיבור דומיין')
  expect(body.querySelector('img')?.getAttribute('src')).toBe('/img/product/form-editor-he.jpg')
  expect(body.querySelector('img')?.getAttribute('alt')).toContain('עורך הטפסים של Formy')
  expect(body.querySelector('img')?.getAttribute('width')).toBe('1554')
  expect(body.querySelector('img')?.getAttribute('height')).toBe('978')
  expect(body.querySelectorAll('h1')).toHaveLength(1)
  expect(body.querySelector('h1')?.textContent?.trim()).toBe(heading)

  const webpage = schemaOf(schemas, 'WebPage')
  expect(webpage.description).toBe(meta('description'))
  expect(webpage.headline).toBe(heading)
  expect(webpage.url).toBe(canonical)
  expect(webpage.mainEntity).toEqual({ '@id': `${canonical}#capabilities-list` })
  // The hero is the picture the JSON-LD names, by the URL its <img> loads and at the file's size.
  expect(webpage.primaryImageOfPage).toEqual({
    '@type': 'ImageObject',
    url: 'https://formy.co.il/img/product/form-editor-he.jpg',
    width: 1554,
    height: 978,
  })
  expect(schemaOf(schemas, 'BreadcrumbList').itemListElement).toEqual([
    { '@type': 'ListItem', position: 1, name: 'בית', item: 'https://formy.co.il/' },
    { '@type': 'ListItem', position: 2, name: 'יכולות', item: 'https://formy.co.il/features' },
    { '@type': 'ListItem', position: 3, name: 'דומיין מותאם לטפסים', item: canonical },
  ])

  const questions = [...body.querySelectorAll('#faq details')].map(item => ({
    '@type': 'Question',
    name: item.querySelector('summary span')?.textContent?.trim(),
    acceptedAnswer: { '@type': 'Answer', text: item.querySelector('p')?.textContent?.trim() },
  }))
  expect(questions).toHaveLength(12)
  expect(schemaOf(schemas, 'FAQPage').mainEntity).toEqual(questions)
  const steps = [...body.querySelectorAll('#workflow ol > li')].map((item, index) => ({
    '@type': 'HowToStep',
    position: index + 1,
    name: item.querySelector('h3')?.textContent?.trim(),
    text: item.querySelector('p')?.textContent?.trim(),
    url: `${canonical}#workflow`,
  }))
  expect(steps).toHaveLength(4)
  expect(schemaOf(schemas, 'HowTo').name).toBe(body.querySelector('#cd-workflow-heading')?.textContent?.trim())
  expect(schemaOf(schemas, 'HowTo').step).toEqual(steps)
  expect(schemaOf(schemas, 'HowTo').description).toBe(steps.map(step => step.text).join(' '))
  const capabilities = [...body.querySelectorAll('#capabilities > div > ul > li')].map((item, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: item.querySelector('h3')?.textContent?.trim(),
    description: `${item.querySelector('p')?.textContent?.trim()} ${[...item.querySelectorAll('ul li > span:last-child')].map(bullet => bullet.textContent?.trim()).join('; ')}`,
  }))
  expect(schemaOf(schemas, 'ItemList').itemListElement).toEqual(capabilities)
  expect(schemaOf(schemas, 'ItemList').numberOfItems).toBe(6)

  const content = `${body.body.textContent} ${metadata.head.innerHTML}`
  expect(content).not.toMatch(/cname\.formy\.co\.il|your-brand\.co\.il|SSL אוטומטי|60 יום|5[-–]30|PT15M|Quality Score|CPL|אפס תחזוקה|הסטטוס בהטפסים שלי הופך לירוק|תמיד CNAME|הכל באותו דומיין/)
  expect(JSON.stringify(schemas)).not.toMatch(/"offers"|"Offer"|"OfferCatalog"|"Service"|"SoftwareApplication"|"totalTime"|InStock|#service|#software/)
  expect(body.querySelector('#capabilities')?.textContent).toContain('רכישת מסלול אינה מפעילה יכולת שאינה זמינה')
  expect(body.body.textContent).toContain('טפסים ותגובות ללא חתימה נשארים ללא הגבלה גם בחינם')
  expect(body.body.textContent).toContain('קישורי פרטיות ודיווח נשארים')
  expect(body.body.textContent).toContain('noindex אינו סיסמה ואינו בידוד לקוחות')
  expect(body.body.textContent).toContain('אינו מגדיר SMTP, SPF או DKIM')
  expect(body.body.textContent).toContain('מסמכי PDF והודעות חתימה נבדקים בנפרד')
  if (capability === true) expect(meta('description')).toContain('הדיווח אינו אימות של דומיין לקוח')
}

function assertDestinations(body: Document, destination: string) {
  for (const ref of ['features_custom_domain', 'features_custom_domain_final']) {
    const link = body.querySelector(`a[href="/${destination}?ref=${ref}"]`)
    expect(link).not.toBeNull()
    expect(link?.textContent).toContain('בקישור הרגיל')
    expect(body.querySelector(`a[href="/pricing"][data-state-ref="${ref}"]`)).not.toBeNull()
  }
  expect(body.querySelector('a[href="/pricing"][data-state-ref="features_custom_domain_related"]')).not.toBeNull()
}

beforeEach(() => {
  Object.assign(actor, { authenticated: false, local: false, selfHosted: false, registration: false })
  setFlags(undefined)
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  setFlags(undefined)
})

describe('custom-domain capability and informational page contract', () => {
  it.each([undefined, null, false, true, 'true', 1])('server-renders strict capability %j with matching claims and stable SEO', async (capability) => {
    setFlags(capability)
    const { body, metadata, schemas } = await renderPage()
    assertClaimParity(body, metadata, schemas, capability)
    assertDestinations(body, 'register')
  })

  it.each(actorModes)('updates the actual mounted page and head without remount for $name', async (mode) => {
    Object.assign(actor, mode)
    setFlags(undefined)
    const { head, wrapper, metadata } = mountPage()
    const originalInstance = wrapper.vm
    const originalHeading = wrapper.get('h1').element

    for (const capability of [undefined, false, true, false, undefined, true]) {
      setFlags(capability)
      await nextTick()
      await renderDOMHead(head)
      const { schemas } = readSchemas(metadata)
      const body = parseHtml(wrapper.html())
      assertClaimParity(body, metadata, schemas, capability)
      assertDestinations(body, mode.destination)
      expect(wrapper.vm).toBe(originalInstance)
      expect(wrapper.get('h1').element).toBe(originalHeading)
    }
    await wrapper.get('#faq summary').trigger('click')
    expect(wrapper.findAll('#faq details')).toHaveLength(12)
  })

  it.each(actorModes)('preserves $name SSR auth handoff while the capability is disabled', async (mode) => {
    Object.assign(actor, mode)
    setFlags(false)
    const { body } = await renderPage()
    assertDestinations(body, mode.authenticated && !mode.local ? 'register' : mode.destination)
  })

  it('reacts to the actual plan matrix independently from domain service availability', async () => {
    setFlags(false)
    const { head, wrapper, metadata } = mountPage()
    const allowances = () => wrapper.findAll('#capabilities > div > ul > li:first-child ul li').map(item => item.text())
    expect(allowances()).toEqual([
      'Free: ללא דומיין מותאם',
      'Lite: ללא דומיין מותאם',
      'Basic: דומיין אחד לסביבת עבודה',
      'Pro: דומיין אחד לסביבת עבודה',
      'Unlimited: דומיינים ללא תקרה לסביבת עבודה',
    ])
    const plans = { tiers: { basic: { name: 'Basic', limits: { custom_domains: 2 } } } }
    setFlags(false, { plans, billing: { enabled: true } })
    await nextTick()
    expect(allowances()[2]).toBe('Basic: עד 2 דומיינים לסביבת עבודה')
    expect(wrapper.get('[role="status"]').text()).toBe(statuses.disabled)
    await renderDOMHead(head)
    const { schemas } = readSchemas(metadata)
    assertClaimParity(parseHtml(wrapper.html()), metadata, schemas, false)
    setFlags(true, { plans, billing: { enabled: false } })
    await nextTick()
    expect(allowances()[2]).toBe('Basic: עד 2 דומיינים לסביבת עבודה')
    expect(wrapper.get('[role="status"]').text()).toBe(statuses.enabled)
    expect(wrapper.text()).toContain('רכישת מסלול אינה מפעילה')
  })

  it('retains all section anchors, useful conditional DNS fields and their RTL/LTR association', async () => {
    const { body } = await renderPage()
    expect(body.querySelector('[dir="rtl"]')).not.toBeNull()
    const links = [...body.querySelectorAll('nav[aria-label="ניווט פנים-עמוד"] a')]
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '#overview', '#trust', '#how-it-works', '#capabilities', '#workflow',
      '#dns', '#use-cases', '#compatibility', '#faq',
    ])
    for (const link of links) expect(body.querySelector(link.getAttribute('href')!)).not.toBeNull()
    const table = body.querySelector('#dns table')!
    expect(table.classList.contains('text-start')).toBe(true)
    expect(table.classList.contains('[&_th]:text-start')).toBe(true)
    expect(table.querySelectorAll('th[scope="col"]')).toHaveLength(3)
    expect(table.querySelector('caption')?.textContent).toContain('הטבלה אינה הוראת פריסה')
    const rows = [...table.querySelectorAll('tbody tr')]
    expect(rows.map(row => [...row.querySelectorAll('td')].slice(0, 2).map(cell => cell.textContent?.trim()))).toEqual([
      ['סוג רשומה (Type)', 'CNAME'],
      ['שם (Host / Name)', 'forms'],
      ['יעד (Target / Value)', 'target.example.com'],
      ['TTL', '3600'],
      ['Proxy (ב-Cloudflare)', 'DNS only'],
    ])
    for (const row of rows) expect(row.children[1].getAttribute('dir')).toBe('ltr')
    const reference = body.querySelector('#dns')?.textContent
    expect(reference).toContain('רק אם השירות מופעל')
    expect(reference).toContain('אין להעתיק את הדוגמאות כהגדרות Formy')
    expect(reference).toContain('לא זמן עד להפעלה')
    expect(reference).toContain('לא המלצה גורפת')
    expect(body.querySelectorAll('#overview span[dir="ltr"], #how-it-works span[dir="ltr"], #compatibility span[dir="ltr"]')).toHaveLength(5)
  })
})
