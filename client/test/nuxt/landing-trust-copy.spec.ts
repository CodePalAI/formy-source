import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import HomePage from '../../pages/index.vue'
import LandingFaq from '../../components/landing/LandingFaq.vue'
import LandingProofPricing from '../../components/landing/LandingProofPricing.vue'
import { useLandingContent } from '../../composables/useLandingContent.js'

mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useLandingMotion', () => ({
  useLandingMotion: () => ({ register: vi.fn(), isEnabled: () => false }),
}))
vi.mock('~/composables/useRenderDiagnostics', () => ({
  useRenderDiagnostics: vi.fn(),
}))
vi.mock('~/composables/useHomePerfDebugFlag', () => ({
  useHomePerfDebugFlag: () => ({ value: false }),
}))
vi.mock('~/composables/useHomePerfDiagnostics', () => ({
  useHomePerfDiagnostics: () => ({ logMark: vi.fn() }),
}))
vi.mock('~/composables/useReveal', () => ({
  useReveal: vi.fn(),
}))

type LinkTarget = string | { name?: string, path?: string, query?: Record<string, string> }
const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, required: true } },
  setup: (props, { slots }) => () => h('a', {
    'data-target': JSON.stringify(props.to),
  }, slots.default?.()),
})

const stubs = {
  NuxtLink: LinkStub,
  UIcon: true,
  LandingIcon: true,
  LandingHero: true,
  LazyLandingCapabilityChips: true,
  LazyLandingFormStarter: true,
  LazyLandingTemplateShelf: true,
  LazyLandingBuildScene: true,
  LazyLandingTopicHubs: true,
  LazyLandingProofPricing: LandingProofPricing,
  LazyLandingFaq: LandingFaq,
  LazyLandingContact: true,
  LazySiteFooter: true,
  LandingBuildScene: true,
  LandingTopicHubs: true,
  LandingContact: true,
  SiteFooter: true,
  PricingTiers: true,
  PricingOrgBand: true,
}

const content = useLandingContent()

describe('homepage trust-copy boundaries', () => {
  it('renders corrected capability limits instead of identity, immutable-evidence or enterprise guarantees', async () => {
    const body = new DOMParser().parseFromString(await renderToString(LandingProofPricing, {
      props: {
        capabilities: content.capabilities,
        primaryCta: { to: { name: 'register' }, label: 'יצירת טופס' },
        ctaWithRef: (ref: string) => ({ name: 'register', query: { ref } }),
      },
      global: { stubs },
    }), 'text/html')
    const capabilities = body.querySelector('.lpp-caps')!

    expect(capabilities.textContent).toContain('חתימה ותיעוד בטופס')
    expect(capabilities.textContent).toContain('קוד אימייל מאמת גישה לתיבה, לא זהות אזרחית')
    expect(capabilities.textContent).toContain('התיעוד אינו מבטיח תוקף משפטי')
    expect(capabilities.textContent).toContain('גישה לצוות')
    expect(capabilities.textContent).toContain('במסגרת המסלול וההרשאות שהגדרתם')
    expect(capabilities.textContent).toContain('בדיקת התאמה לארגון')
    expect(capabilities.textContent).toContain('אין כאן הבטחה ל-SSO זמין')
    expect(capabilities.textContent).not.toMatch(/חתימה דיגיטלית מאומתת|אימות זהות בקוד|שרשרת ראיות חסינת שינוי|שיתוף ברמת השדה|מוכן לארגונים/)
  })

  it('server-renders actual homepage FAQ answers with identical FAQPage structured data', async () => {
    const head = createHead()
    const html = await renderToString(HomePage, { global: { stubs, plugins: [head] } })
    const body = new DOMParser().parseFromString(html, 'text/html')
    const { headTags } = await renderSSRHead(head)
    const metadata = new DOMParser().parseFromString(`<html><head>${headTags}</head></html>`, 'text/html')
    const schemas = [...metadata.querySelectorAll('script[type="application/ld+json"]')]
      .map(script => JSON.parse(script.textContent || '{}'))
    const faq = schemas.find(schema => schema['@type'] === 'FAQPage')

    expect(body.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(faq).toBeDefined()
    expect(faq.mainEntity).toHaveLength(content.faq.length)
    expect(body.querySelectorAll('#faq details')).toHaveLength(content.faq.length)
    for (const [index, item] of content.faq.entries()) {
      const answer = body.getElementById(`lp-faq-${item.key}`)!
      expect(answer).not.toBeNull()
      expect(answer.closest('details')?.querySelector('summary')?.textContent?.trim()).toBe(item.question)
      expect(answer.closest('[hidden], [aria-hidden="true"], .sr-only, .hidden')).toBeNull()
      const answerText = answer.querySelector('[data-faq-answer]')?.textContent?.trim()
      expect(answerText).toBe(item.answer)
      expect(faq.mainEntity[index]).toEqual({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: answerText },
      })
      if (item.link) {
        expect(answer.querySelector(`a[data-target='${JSON.stringify(item.link.to)}']`)?.textContent?.trim()).toBe(item.link.label)
      }
    }
    expect(body.getElementById('lp-faq-free')).not.toBeNull()
    const free = body.getElementById('lp-faq-free')!.textContent
    expect(free).toContain('תגובות ללא חתימה ללא הגבלת כמות')
    expect(free).toContain('בכפוף למגבלת השדות במסלול')
    expect(free).toContain('חתימות עד למכסה החודשית')
    expect(free).toContain('לייצא הגשות ל-PDF')
    expect(free).toContain('המכסות, היכולות וזמינותן')
    expect(free).toContain('עמוד המחירים')
    expect(free).not.toMatch(/בייסיק מוסיף|פרו מוסיף|מוסיף דומיינים|אינטגרציות מתקדמות/)
    const signature = body.getElementById('lp-faq-signature')!.textContent
    expect(signature).toContain('מאמת גישה לתיבה ולא זהות אזרחית')
    expect(signature).toContain('התיעוד אינו מבטיח קבילות משפטית')
    expect(signature).not.toMatch(/עומדת בדרישות חוק|חסינת שינוי|ניתן לאמת בכל רגע/)
    // The answer said only that load time depends on the form (2026-11 audit).
    expect(body.getElementById('lp-faq-mobile')).toBeNull()
    const security = body.getElementById('lp-faq-security')!.textContent
    expect(security).toContain('אינה חלה על הגשות חתומות')
    expect(security).toContain('משתמש מורשה יכול למחוק ידנית')
    expect(security).toContain('עותקים שהורדו או נשלחו דורשים טיפול נפרד')
    // The hosting facts /about publishes, checked against production on
    // 2026-10-17; nothing it does not say (a region in Europe, a cipher).
    expect(security).toContain('Amazon Web Services, באזור us-east-1 בארצות הברית')
    expect(security).toContain('אין כרגע אפשרות לבחור אחסון בישראל או באיחוד האירופי')
    expect(security).not.toMatch(/Frankfurt|AES-256|ISO 27001|SOC 2/)
    expect(JSON.stringify(schemas)).not.toMatch(/"aggregateRating"|"reviewCount"/)
  })
})
