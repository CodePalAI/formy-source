import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, type PropType } from 'vue'
import { mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import SmsPage from '../../pages/features/sms-notifications.vue'

const actor = vi.hoisted(() => ({
  authenticated: false,
  local: false,
  selfHosted: false,
  registration: false,
}))
const heading = 'התראות SMS לטפסים: הודעה לנייד על כל תגובה חדשה'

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
mockNuxtImport('useRoute', () => () => ({ path: '/features/sms-notifications', params: {} }))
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
const stubs = { NuxtLink: LinkStub, UIcon: true }
const wrappers: ReturnType<typeof mount>[] = []

beforeEach(() => {
  Object.assign(actor, { authenticated: false, local: false, selfHosted: false, registration: false })
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('/features/sms-notifications', () => {
  it('server-renders the answer, the plan table and the honest limits', async () => {
    const html = await renderToString(SmsPage, { global: { stubs, plugins: [createHead()] } })
    const document = new DOMParser().parseFromString(html, 'text/html')

    expect(document.querySelectorAll('h1')).toHaveLength(1)
    expect(document.querySelector('h1')?.textContent?.trim()).toBe(heading)
    const hero = document.querySelector('section[aria-labelledby="sms-hero-heading"]')!
    expect(hero.textContent).toContain('לעד 10 מספרי נייד')
    expect(hero.textContent).toContain('25 ב-Lite, ‏150 ב-Basic ו-500 ב-Pro')
    expect(hero.textContent).toContain('Formy לא שולחת הודעות וואטסאפ')
    expect(hero.querySelector('a[href="/authors/tomer-gal"]')?.getAttribute('rel')).toBe('author')
    expect(hero.querySelector('time[datetime="2026-11-20"]')).not.toBeNull()
    const heroImage = hero.querySelector('figure img')!
    expect(heroImage.getAttribute('src')).toContain('/img/product/sms-settings-respondent-he-900.jpg')
    expect(heroImage.getAttribute('width')).toBe('900')
    expect(heroImage.getAttribute('height')).toBe('1120')
    expect(heroImage.getAttribute('alt')).toContain('משיב הטופס, לפי שדה טלפון')
    expect(hero.querySelector('figure source[type="image/webp"]')?.getAttribute('srcset')).toContain('/img/product/sms-settings-respondent-he-900.webp')

    const plans = [...document.querySelectorAll('#plans table')][0]
    expect([...plans.querySelectorAll('tbody tr')].map(row => [...row.querySelectorAll('th, td')].map(cell => cell.textContent?.trim()))).toEqual([
      ['Free (חינמי)', 'לא', '0'],
      ['Lite (לייט)', 'כן', '25'],
      ['Basic (בייסיק)', 'כן', '150'],
      ['Pro (פרו)', 'כן', '500'],
      ['ללא הגבלה', 'כן', 'ללא תקרה חודשית'],
    ])

    expect([...document.querySelectorAll('#howto ol > li h3')]).toHaveLength(8)
    expect(document.querySelector('#respondent blockquote')?.textContent?.trim())
      .toBe('אני מסכים/ה לקבל הודעת SMS תפעולית בקשר לתגובה שלי לטופס הזה.')
    expect(document.querySelector('#signing')?.textContent).toContain('SMS בסבב יוצא רק למספר שיש לו הרשאה')
    const limits = document.querySelector('#limits')!.textContent!
    expect(limits).toContain('לא וואטסאפ')
    expect(limits).toContain('לא תזכורות מתוזמנות')
    expect(limits).toContain('דבר פרסומת')
    expect(document.querySelector('#limits a[href="/features/appointment-booking"]')).not.toBeNull()
    expect(document.querySelector('#signing a[href="/features/send-for-signature"]')).not.toBeNull()

    const figures = [...document.querySelectorAll('main figure img, figure img')]
      .filter(img => !img.closest('section[aria-labelledby="sms-hero-heading"]'))
    expect(figures.map(img => img.getAttribute('src')?.replace(/^.*\/img\//, '/img/'))).toEqual([
      '/img/product/sms-catalog-card-he-900.jpg',
      '/img/product/sms-settings-fixed-he-900.jpg',
      '/img/product/sms-consent-public-mobile-he-585.jpg',
      '/img/product/sms-events-not-sent-he-900.jpg',
    ])
    for (const img of figures) {
      expect(img.getAttribute('loading')).toBe('lazy')
      expect(Number(img.getAttribute('width'))).toBeGreaterThan(0)
      expect(Number(img.getAttribute('height'))).toBeGreaterThan(0)
      expect(img.getAttribute('alt')?.length).toBeGreaterThan(40)
    }
    expect(document.querySelector('#howto')?.textContent).toContain('מספרי טלפון ניידים')
    expect(document.querySelector('#respondent img[alt*="אין הסכמה תקפה ל-SMS"]')).not.toBeNull()
    expect(document.querySelector('#respondent figcaption')?.textContent).toContain('לא מסומנת מראש')

    for (const slug of [
      'sales-lead-capture-form-template',
      'tenant-maintenance-request-form-template',
      'vehicle-service-booking-form-template',
    ]) {
      expect(document.querySelector(`#examples a[href="/templates/${slug}"]`), slug).not.toBeNull()
    }
  })

  it('sends visitors into the real flow with an allowlisted ref', () => {
    const wrapper = mount(SmsPage, { global: { stubs, plugins: [createHead()] } })
    wrappers.push(wrapper)
    const start = wrapper.get('[data-testid="sms-notifications-start"]')
    expect(start.attributes('href')).toBe('/register?ref=features_sms_notifications')
    expect(wrapper.find('a[href="/register?ref=features_sms_notifications_final"]').exists()).toBe(true)
  })

  it('emits metadata and structured data that match the visible page', async () => {
    const head = createHead()
    const html = await renderToString(SmsPage, { global: { stubs, plugins: [head] } })
    const body = new DOMParser().parseFromString(html, 'text/html')
    const { headTags } = await renderSSRHead(head)
    const document = new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html')
    const meta = (name: string) => document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')

    expect(document.title).toBe('התראות SMS לטפסים (מ-Lite): הודעה לנייד על כל תגובה | Formy')
    expect(meta('description')!.length).toBeLessThanOrEqual(160)
    expect(meta('og:title')).toBe(document.title)
    expect(meta('robots') || '').not.toMatch(/noindex|none/)
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://formy.co.il/features/sms-notifications')

    const schemas = [...document.querySelectorAll('script[type="application/ld+json"]')].map(script => JSON.parse(script.textContent || '{}'))
    const byType = (type: string) => schemas.filter(schema => schema['@type'] === type)
    expect(byType('WebPage')).toHaveLength(1)
    expect(byType('HowTo')).toHaveLength(1)
    expect(byType('FAQPage')).toHaveLength(1)
    expect(JSON.stringify(schemas)).not.toMatch(/speakable|aggregateRating/)

    const page = byType('WebPage')[0]
    expect(page.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', url: 'https://formy.co.il/authors/tomer-gal' })
    expect(page.dateModified).toBe('2026-11-20')
    expect(page.datePublished).toBe('2026-10-17')
    expect(page.primaryImageOfPage).toMatchObject({
      '@type': 'ImageObject',
      url: 'https://formy.co.il/img/product/sms-settings-respondent-he-900.jpg',
      width: 900,
      height: 1120,
    })

    const visibleSteps = [...body.querySelectorAll('#howto ol > li h3')].map(node => node.textContent?.trim())
    expect(byType('HowTo')[0].step.map((step: { name: string }) => step.name)).toEqual(visibleSteps)

    const visibleQuestions = [...body.querySelectorAll('#faq h3')].map(node => node.textContent?.trim())
    const visibleAnswers = [...body.querySelectorAll('#faq h3 + p')].map(node => node.textContent?.trim())
    const faq = byType('FAQPage')[0].mainEntity
    expect(faq.map((item: { name: string }) => item.name)).toEqual(visibleQuestions)
    expect(faq.map((item: { acceptedAnswer: { text: string } }) => item.acceptedAnswer.text)).toEqual(visibleAnswers)
  })
})
