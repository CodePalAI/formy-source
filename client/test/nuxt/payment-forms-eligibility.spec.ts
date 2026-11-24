// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, h, nextTick, ref, unref } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import PaymentPage from '../../pages/features/payment-forms.vue'
import StripeTutorial from '../../components/pages/integrations/StripePaymentIntegrationBody.vue'
import { localizeTemplateForLocale } from '../support/template-content.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'

const pageMocks = vi.hoisted(() => ({
  head: vi.fn(),
  seo: vi.fn(),
}))
const enabled = ref<boolean | undefined>(false)
const authenticated = ref(false)
const localActor = ref(false)

mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appName: 'Formy', appUrl: 'https://formy.example.test' },
}))
mockNuxtImport('useHead', () => pageMocks.head)
mockNuxtImport('useOpnSeoMeta', () => pageMocks.seo)

vi.mock('~/composables/useFeatureFlag.js', () => ({
  useFeatureFlag: (_name: string, fallback: unknown) => fallback,
  useFeatureFlagRef: () => enabled,
}))
vi.mock('~/composables/useCurrentActor.js', () => ({
  useCurrentActor: () => ({ isAuthenticated: authenticated, isLocalActorMode: localActor }),
}))

const Link = defineComponent({
  name: 'NuxtLink',
  props: ['to'],
  setup(props, { slots }) {
    return () => h('a', { href: typeof props.to === 'string' ? props.to : undefined }, slots.default?.())
  },
})
const stubs = { NuxtLink: Link, UIcon: true, UButton: Link }
const mountPage = () => mount(PaymentPage, { global: { stubs } })
const schemas = () => pageMocks.head.mock.calls.at(-1)[0].script.map(
  (script: { innerHTML: string }) => JSON.parse(unref(script.innerHTML)),
)
enableAutoUnmount(afterEach)

describe('payment eligibility before acquisition', () => {
  beforeEach(() => {
    enabled.value = false
    authenticated.value = false
    localActor.value = false
    pageMocks.head.mockClear()
    pageMocks.seo.mockClear()
  })

  it.each([false, undefined])('fails closed for payment availability %s without hiding the guide', async (flag) => {
    enabled.value = flag
    const wrapper = await mountPage()
    const notice = wrapper.get('[data-testid="payment-availability"]')
    expect(notice.text()).toContain('אינה זמינה כעת')
    expect(wrapper.get('#eligibility').text()).toContain('Express')
    expect(wrapper.get('#eligibility').text()).toContain('Custom')
    expect(wrapper.attributes('dir')).toBe('rtl')

    const signup = wrapper.findAllComponents(Link).find(link => link.props('to')?.name === 'register')
    expect(signup).toBeTruthy()
    expect(signup?.text()).toBe('יצירת טופס הרשמה בחינם')
    expect(notice.element.compareDocumentPosition(signup!.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const seo = pageMocks.seo.mock.calls.at(-1)[0]
    expect(unref(seo.description)).toContain('אינה זמינה כעת')
    expect(unref(seo.ogUrl)).toBe('https://formy.example.test/features/payment-forms')
    expect(seo.robots).toBeUndefined()
    const jsonLd = schemas()
    expect(jsonLd.map(schema => schema['@type'])).not.toContain('Service')
    expect(jsonLd.map(schema => schema['@type'])).not.toContain('SoftwareApplication')
    expect(JSON.stringify(jsonLd)).not.toContain('InStock')
    expect(JSON.stringify(jsonLd)).not.toContain('#service')
    expect(jsonLd.find(schema => schema['@type'] === 'WebPage').description).toBe(unref(seo.description))
  })

  it('updates availability reactively without converting an enabled flag into merchant eligibility', async () => {
    const wrapper = await mountPage()
    enabled.value = true
    await nextTick()
    expect(wrapper.get('[data-testid="payment-availability"]').text()).toContain('חשבון עסק זכאי')
    expect(wrapper.get('[data-testid="payment-availability"]').text()).not.toContain('אינה זמינה כעת')
    expect(wrapper.text()).toContain('אינם אישור לזכאות העסק')
    expect(unref(pageMocks.seo.mock.calls.at(-1)[0].description)).toContain('ILS אינו אישור לזיכוי בישראל')
    const faq = schemas().find(schema => schema['@type'] === 'FAQPage')
    expect(faq.mainEntity[0].acceptedAnswer.text).toBe(wrapper.get('[data-testid="payment-availability"]').text())
  })

  it.each(['guest', 'authenticated', 'local'] as const)('preserves the %s form-creation destination and attribution', async (actor) => {
    authenticated.value = actor === 'authenticated'
    localActor.value = actor === 'local'
    const wrapper = await mountPage()
    const ctas = wrapper.findAllComponents(Link).filter(link =>
      link.props('to')?.query?.ref?.startsWith('features_payment_forms'),
    )
    expect(ctas).toHaveLength(2)
    expect(ctas.map(link => link.props('to'))).toEqual([
      { name: actor === 'guest' ? 'register' : 'forms-create', query: { ref: 'features_payment_forms' } },
      { name: actor === 'guest' ? 'register' : 'forms-create', query: { ref: 'features_payment_forms_final' } },
    ])
    expect(ctas.every(link => link.text().includes('טופס הרשמה'))).toBe(true)
  })

  it('renders every FAQ answer and prerequisite step exactly as described in JSON-LD', async () => {
    const wrapper = await mountPage()
    const jsonLd = schemas()
    const faq = jsonLd.find(schema => schema['@type'] === 'FAQPage')
    expect(wrapper.findAll('#faq details')).toHaveLength(faq.mainEntity.length)
    for (const question of faq.mainEntity) {
      expect(wrapper.get('#faq').text()).toContain(question.name)
      expect(wrapper.get('#faq').text()).toContain(question.acceptedAnswer.text)
    }
    const howTo = jsonLd.find(schema => schema['@type'] === 'HowTo')
    expect(howTo.totalTime).toBeUndefined()
    for (const step of howTo.step) {
      expect(wrapper.get('#workflow').text()).toContain(step.name)
      expect(wrapper.get('#workflow').text()).toContain(step.text)
    }
  })

  it('keeps the linked tutorial disabled-state message before instructions and its CTA on eligibility', async () => {
    const wrapper = mount(StripeTutorial, { global: { stubs } })
    expect(wrapper.get('[aria-labelledby="stripe-eligibility-heading"]').text()).toContain('אינה זמינה כעת')
    expect(wrapper.get('#stripe-cta-heading').text()).toContain('בדקו התאמה')
    expect(wrapper.findAllComponents(Link).every(link => link.props('to') === '/features/payment-forms#eligibility')).toBe(true)
    enabled.value = true
    await nextTick()
    expect(wrapper.text()).not.toContain('אינה זמינה כעת')
    expect(wrapper.text()).toContain('חשבון העסק זכאי')
  })
})

// The Hebrew overlay on the API's booking fields. An owned booking template
// is its own file and inherits nothing from the API.
const BOOKING = 'session-booking-and-payment-form-template'

describe('booking/payment template technical inheritance', () => {
  it.runIf(!isOwnedTemplateSlug(BOOKING)).each(['text', 'payment'])('preserves independent %s field instances while making copy safe', (type) => {
    const base = {
      slug: BOOKING,
      structure: {
        properties: Array.from({ length: 11 }, (_, index) => ({
          id: `field-${index}`,
          type: index === 8 ? type : 'text',
          name: `Field ${index}`,
        })),
      },
    }
    const first = localizeTemplateForLocale(base, 'he')
    const second = localizeTemplateForLocale(base, 'he')
    expect(first.structure.properties.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
    expect(first.structure.properties[8].type).toBe(type)
    expect(first.structure.properties[8].help).toContain('אין להזין מספר כרטיס או CVV בשדה טקסט')
    expect(first.structure.submit_button_text).toBe('שליחת בקשה לפגישה')
    first.structure.properties[8].name = 'Changed in the first instance'
    expect(second.structure.properties[8].name).toBe('תשלום והמשך טיפול')
    expect(base.structure.properties[8].name).toBe('Field 8')
  })
})
