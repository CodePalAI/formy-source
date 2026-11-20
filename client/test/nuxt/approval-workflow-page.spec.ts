import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type PropType } from 'vue'
import { mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import ApprovalPage from '../../pages/features/approval-workflow.vue'

const actor = vi.hoisted(() => ({
  authenticated: false,
  local: false,
  selfHosted: false,
  registration: false,
}))
const template = 'hardware-or-software-purchase-request-form-template'
const heading = 'תהליך אישור מסמכים — מהבקשה להחלטה'

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => actor.local),
}))
mockNuxtImport('useFeatureFlag', () => (name: string) =>
  name === 'self_hosted' ? actor.selfHosted : actor.registration)
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (_name: string, fallback: unknown) => computed(() => fallback),
  useFeatureFlag: (name: string) => name === 'self_hosted' ? actor.selfHosted : actor.registration,
}))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => ({ path: '/features/approval-workflow', params: {} }))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)

type LinkTarget = string | { name?: string; path?: string; query?: Record<string, string> }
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
const stubs = { NuxtLink: LinkStub }
const wrappers: ReturnType<typeof mount>[] = []

function renderPage() {
  const wrapper = mount(ApprovalPage, { global: { stubs, plugins: [createHead()] } })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  Object.assign(actor, { authenticated: false, local: false, selfHosted: false, registration: false })
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('approval workflow acquisition contract', () => {
  it('server-renders a sequential purchase example without pretending the template already has approvers', async () => {
    const html = await renderToString(ApprovalPage, { global: { stubs, plugins: [createHead()] } })
    const document = new DOMParser().parseFromString(html, 'text/html')
    expect(document.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(document.querySelector('h1')?.textContent?.trim()).toBe(heading)
    const hero = document.querySelector('section[aria-labelledby="aw-hero-heading"]')!
    expect(hero.textContent).toContain('לא שרשרת אישורים מוכנה')
    expect(hero.textContent).toContain('במסלול החינמי מסירים את שדה הקבצים')
    expect(hero.textContent).toContain('לא תהליך פעיל ולא אישור שכבר התקבל')
    expect([...hero.querySelectorAll('ol h3')].map(node => node.textContent?.trim())).toEqual([
      'העובד מגיש בקשת רכש', 'המנהל הישיר מחליט', 'כספים מחליטים אחרי המנהל',
    ])
    expect(hero.querySelector(`a[href="/templates/${template}"]`)).not.toBeNull()
    expect(document.querySelector('#howto')?.textContent).toContain('שמרו את הגדרות השרשרת')
    expect(document.querySelector('#howto')?.textContent).toContain('אל תאשרו את שתי הפעולות מחשבון השולח')
  })

  it('uses the shipped quota matrix and exposes the API ceiling separately from nominal plan capacity', () => {
    const wrapper = renderPage()
    expect(wrapper.findAll('#plans tbody tr').map(row => row.findAll('th, td').map(cell => cell.text()))).toEqual([
      ['חינם', 'עד 3', '5', '1'],
      ['לייט', 'עד 5', '25', '1'],
      ['בייסיק', 'עד 10', '150', '3'],
      ['פרו', 'עד 20', '500', '10'],
      ['Unlimited', 'עד 20', 'ללא תקרה', 'ללא תקרה'],
    ])
    expect(wrapper.get('#plans').text()).toContain('שמירת ההגדרות מוגבלת כרגע ל-20')
    expect(wrapper.get('#plans').text()).toContain('המגבלה כוללת כל חותם, מאשר, מאשר קבלה ונמען עותק')
    expect(wrapper.get('#math').text()).toContain('אין צורך לשדרג רק כדי שהמנהל וכספים יאשרו')
    expect(wrapper.get('#math').text()).toContain('מעל מגבלת החינם')
    expect(wrapper.get('#metered').text()).toContain('טפסים ותגובות ללא חתימה — ללא הגבלה גם בחינם')
    expect(wrapper.get('#metered').text()).toContain('עדיין מסמך אחד, לא חיוב נפרד לכל חותם')
    // Rounds are sequential: no editor, assistant or API-token path places two steps side by side.
    expect(wrapper.get('#limits').text()).toContain('המשתתפים פועלים אחד אחרי השני')
    expect(wrapper.get('#limits').text()).toContain('לא בעורך, לא בעוזר ה-AI ולא דרך מפתח API')
    expect(wrapper.get('#limits').text()).not.toContain('ממשק ה-API תומך')
    // The customer-acceptance case links its owner page.
    expect(wrapper.get('#use-cases').find('a[href="/features/quote-acceptance"]').text()).toContain('אישור הצעת מחיר בחתימת הלקוח')
  })

  it('distinguishes pending, rejected, revised and completed decisions from transport and sender actions', () => {
    const wrapper = renderPage()
    expect(wrapper.get('#overview').text()).toContain('חתימת מגיש הבקשה, הודעה שנשלחה או PDF שהופק אינם מחליפים')
    expect(wrapper.get('#limits').text()).toContain('דחייה עוצרת את השרשרת')
    expect(wrapper.get('#limits').text()).toContain('נדרשות החלטות חדשות על הגרסה החדשה')
    expect(wrapper.get('#limits').text()).toContain('פקיעת תוקף אינה אישור')
    expect(wrapper.get('#limits').text()).toContain('200 הזמנות לסביבת עבודה בשעה')
    expect(wrapper.get('#limits').text()).toContain('הודעה שבתור אינן הוכחת מסירה')
    expect(wrapper.get('#howto').text()).toContain('נסו בקשה נוספת')
    expect(wrapper.get('#faq').text()).toContain('עותק הוא לידיעה בלבד')
    expect(wrapper.text()).not.toMatch(/שמונה דקות|עד 5 טפסים|כל חותם נספר כיחידה/)
  })

  it('credits competing native workflows and keeps full workload caveats and a no-switch alternative', () => {
    const wrapper = renderPage()
    const alternatives = wrapper.get('#alternatives')
    expect(alternatives.text()).toContain('מתי לא צריך להחליף מערכת')
    expect(alternatives.text()).toContain('עד 15 שלבים')
    expect(alternatives.text()).toContain('עד 1,000 תגובות בחודש')
    expect(alternatives.text()).toContain('אלה אינם מספרי מאשרים')
    expect(alternatives.text()).toContain('משך הרצה רגילה מוגבל ל-30 יום')
    expect(alternatives.text()).toContain('לא הבטחת חיסכון או שקילות מלאה')
    expect(alternatives.findAll('a').map(link => link.attributes('href'))).toContain('https://www.iforms.co.il/Prices')
    expect(alternatives.findAll('a').map(link => link.attributes('href'))).toContain('https://www.fillout.com/help/approval-workflows')
    expect(alternatives.get('a[href="https://www.fillout.com/help/approval-workflows"]').text())
      .toBe('תהליכי אישור ב-Fillout')
    expect(alternatives.get('a[href="https://learn.microsoft.com/en-us/power-automate/get-started-approvals"]').text())
      .toBe('תהליכי אישור ב-Power Automate')
    expect(alternatives.text()).toContain('5.9.2026')
  })

  it.each([
    { name: 'anonymous', authenticated: false, local: false, selfHosted: false, registration: false, destination: 'register' },
    { name: 'authenticated', authenticated: true, local: false, selfHosted: false, registration: false, destination: 'forms-create' },
    { name: 'local actor', authenticated: false, local: true, selfHosted: true, registration: false, destination: 'forms-create' },
    { name: 'closed self-hosted registration', authenticated: false, local: false, selfHosted: true, registration: false, destination: 'login' },
    { name: 'open self-hosted registration', authenticated: false, local: false, selfHosted: true, registration: true, destination: 'register' },
  ])('preserves the $name destination and purchase-template query on both CTAs', async (mode) => {
    Object.assign(actor, mode)
    const wrapper = renderPage()
    await nextTick()
    const targets = wrapper.findAllComponents(LinkStub).map(link => link.props('to'))
    for (const ref of ['features_approval_workflow', 'features_approval_workflow_final']) {
      expect(targets).toContainEqual({ name: mode.destination, query: { template, ref } })
    }
  })

  it('emits matching SSR metadata, FAQ and manual setup schema without changing the social-image family', async () => {
    const head = createHead()
    const html = await renderToString(ApprovalPage, { global: { stubs, plugins: [head] } })
    const body = new DOMParser().parseFromString(html, 'text/html')
    const { headTags } = await renderSSRHead(head)
    const document = new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html')
    const meta = (name: string) => document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')
    expect(document.title).toBe('תהליך אישור מסמכים ובקשות רכש | Formy')
    expect(meta('description')).toContain('ללא חתימה מיותרת')
    expect(meta('og:title')).toBe(document.title)
    expect(meta('twitter:title')).toBe(document.title)
    expect(meta('og:description')).toBe(meta('description'))
    expect(meta('twitter:description')).toBe(meta('description'))
    expect(meta('og:image')).toBe('https://formy.co.il/img/social-preview.jpg')
    expect(meta('twitter:image')).toBe(meta('og:image'))
    expect(meta('robots') || '').not.toMatch(/noindex|none/)
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://formy.co.il/features/approval-workflow')
    const schemas = [...document.querySelectorAll('script[type="application/ld+json"]')].map(script => JSON.parse(script.textContent || '{}'))
    expect(schemas.find(schema => schema['@type'] === 'WebPage')).toMatchObject({
      headline: heading, dateModified: '2026-11-15', name: document.title, description: meta('description'),
    })
    // The page shows no picture, so it claims none: the social card is og:image only.
    expect(schemas.find(schema => schema['@type'] === 'WebPage').primaryImageOfPage).toBeUndefined()
    const faq = schemas.find(schema => schema['@type'] === 'FAQPage')
    expect(faq.mainEntity).toEqual([...body.querySelectorAll('#faq details')].map(details => ({
      '@type': 'Question',
      name: details.querySelector('summary')?.textContent?.trim(),
      acceptedAnswer: { '@type': 'Answer', text: details.querySelector('p')?.textContent?.trim() },
    })))
    const howto = schemas.find(schema => schema['@type'] === 'HowTo')
    expect(howto.totalTime).toBeUndefined()
    expect(howto.step.map((step: { text: string }) => step.text)).toEqual(
      [...body.querySelectorAll('#howto li p')].map(node => node.textContent?.trim()),
    )
  })
})
