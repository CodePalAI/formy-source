// @vitest-environment nuxt
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, defineComponent, h, ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import RegisterIntentPanel from '~/components/pages/auth/components/RegisterIntentPanel.vue'
import { useRegisterIntentCard } from '~/composables/useRegisterIntentCard'
import { templateContentHe, warmTemplateQueries } from '../support/template-content.js'
import { legacyExample } from '../support/template-ownership.js'

/**
 * The register page restates what the visitor already chose. The card is a
 * promise about what happens after sign-up, so it may only state facts that
 * are live: the template's real name, as its page renders it, the plan's real
 * price, and the AI builder only where the deployment runs it.
 */

// A template whose page is the API's record under its Hebrew overlay, which
// names it and leaves the API's image (an owned template is its own file).
const TEMPLATE = legacyExample('car-sale-agreement-form-template', file => typeof file.he?.name === 'string'
  && file.he.image_url === undefined)
const TEMPLATE_HEBREW_NAME = TEMPLATE && templateContentHe[TEMPLATE].name

const state = vi.hoisted(() => ({
  flags: {} as Record<string, unknown>,
  get: vi.fn(),
  logEvent: vi.fn(),
}))

mockNuxtImport('useAmplitude', () => () => ({ logEvent: state.logEvent }))

vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (path: string, fallback: unknown) => computed(() => (path in state.flags ? state.flags[path] : fallback)),
  useFeatureFlag: (path: string, fallback: unknown) => (path in state.flags ? state.flags[path] : fallback),
}))
vi.mock('~/api/templates', () => ({
  templatesApi: { get: (...args: unknown[]) => state.get(...args) },
}))

const MATRIX = {
  currency: 'ILS',
  tier_order: ['free', 'lite', 'basic', 'pro', 'enterprise'],
  trial: null as null | object,
  tiers: {
    lite: { name: 'Lite', price: { monthly: 35, yearly: 29 } },
    basic: { name: 'Basic', price: { monthly: 89, yearly: 74 } },
    pro: { name: 'Pro', price: { monthly: 179, yearly: 149 } },
  },
}

let queryClient: QueryClient

// The page's wiring: the composable decides, the panel draws.
const Harness = defineComponent({
  props: { intent: { type: Object, default: null } },
  setup(props) {
    const card = useRegisterIntentCard(() => props.intent)
    return () => h(RegisterIntentPanel, { card: card.value })
  },
})

function mountPanel(intent: object | null) {
  return mount(Harness, {
    props: { intent },
    attachTo: document.body,
    global: {
      plugins: [[VueQueryPlugin, { queryClient }]],
      stubs: { UIcon: { props: ['name'], template: '<span :data-icon="name" />' } },
    },
  })
}

// Loads the content registry too, which every case's template query reads.
beforeAll(() => warmTemplateQueries(TEMPLATE ?? []))

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  state.flags = { plans: { ...MATRIX }, ai_features: true }
  state.get.mockReset()
  state.logEvent.mockReset()
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key}${JSON.stringify(params)}` : key),
    locale: ref('he'),
  }))
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('register intent panel', () => {
  it.runIf(TEMPLATE)('names the template that will open after sign-up as its page does', async () => {
    // The API's record of a template can be English or older than its page.
    state.get.mockResolvedValue({
      slug: TEMPLATE, name: 'English API name', image_url: '/img/templates/car.jpg', questions: new Array(40).fill({}),
    })
    const wrapper = mountPanel({ kind: 'template', template: TEMPLATE })
    await vi.waitFor(() => expect(wrapper.text()).toContain(TEMPLATE_HEBREW_NAME), { timeout: 10_000 })

    expect(state.get).toHaveBeenCalledWith(TEMPLATE, { retry: false })
    const card = wrapper.get('[data-testid="register-intent"]')
    expect(card.attributes('data-intent')).toBe('template')
    expect(card.text()).not.toContain('English API name')
    expect(card.text()).toContain('auth.register.intent.template_next')
    expect(card.get('img').attributes('src')).toContain('/img/templates/car.jpg')
    expect(card.get('img').attributes('alt')).toBe('')
    // Only what the card shows is kept, not the form schema.
    const kept = queryClient.getQueryData(['templates', 'register-card', TEMPLATE]) as Record<string, unknown>
    expect(Object.keys(kept)).toEqual(['name', 'image', 'stage'])
    expect(kept).toMatchObject({ name: TEMPLATE_HEBREW_NAME, image: '/img/templates/car.jpg' })
  })

  it('promises nothing for an official template its page would not render', async () => {
    state.get.mockResolvedValue({ slug: 'english-only', name: 'English only', image_url: '/img/templates/en.jpg' })
    const wrapper = mountPanel({ kind: 'template', template: 'english-only' })
    await vi.waitFor(() => expect(state.get).toHaveBeenCalled())
    await flushPromises()

    expect(wrapper.find('[data-testid="register-intent"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('English only')
  })

  it('keeps a three-field summary of the template for the desktop stage, not its schema', async () => {
    // An author's own template, which its page shows as the author wrote it.
    state.get.mockResolvedValue({
      slug: 'rental',
      creator_id: 7,
      name: 'תבנית חוזה שכירות',
      structure: {
        title: 'הסכם שכירות',
        submit_button_text: 'שמירת הסכם השכירות',
        properties: [
          { type: 'nf-text', name: 'פתיח' },
          { type: 'text', name: 'מספר זהות של השוכר' },
          { type: 'text', name: 'שם השוכר' },
          { type: 'phone_number', name: 'טלפון השוכר' },
          { type: 'text', name: 'כתובת הנכס המושכר' },
          { type: 'text', name: 'תנאים מיוחדים' },
          { type: 'signature', name: 'חתימת השוכר' },
        ],
      },
    })
    mountPanel({ kind: 'template', template: 'rental' })
    await vi.waitFor(() => expect(queryClient.getQueryData(['templates', 'register-card', 'rental'])).toBeTruthy())

    expect(queryClient.getQueryData(['templates', 'register-card', 'rental'])).toEqual({
      name: 'תבנית חוזה שכירות',
      image: null,
      stage: {
        title: 'הסכם שכירות',
        fields: [
          { label: 'שם השוכר', value: 'נועה אבירם', ltr: false },
          { label: 'טלפון השוכר', value: '050-123-4567', ltr: true },
          { label: 'כתובת הנכס המושכר', value: 'הנרקיסים 14, רמת גן', ltr: false },
        ],
        signature: 'חתימת השוכר',
        submitLabel: 'שמירת הסכם השכירות',
      },
    })
  })

  it('reuses the template a visitor was just reading, with no second request', () => {
    queryClient.setQueryData(['templates', 'slug', 'health-declaration'], { slug: 'health-declaration', name: 'הצהרת בריאות' })
    const wrapper = mountPanel({ kind: 'template', template: 'health-declaration' })

    expect(wrapper.text()).toContain('הצהרת בריאות')
    expect(state.get).not.toHaveBeenCalled()
  })

  it('promises nothing for a template that cannot be found', async () => {
    state.get.mockRejectedValue(new Error('404'))
    const wrapper = mountPanel({ kind: 'template', template: 'gone' })
    await flushPromises()

    expect(wrapper.find('[data-testid="register-intent"]').exists()).toBe(false)
  })

  it('states the chosen plan with its live price and cycle', () => {
    const yearly = mountPanel({ kind: 'plan', plan: 'basic', yearly: true }).get('[data-testid="register-intent"]')

    expect(yearly.attributes('data-intent')).toBe('plan')
    expect(yearly.text()).toContain('Basic')
    expect(yearly.text()).toContain('₪74')
    expect(yearly.text()).toContain('pricing.subscription.billed_yearly')
    expect(yearly.text()).toContain('auth.register.intent.plan_next')
    expect(yearly.text()).not.toContain('plan_next_trial')

    const monthly = mountPanel({ kind: 'plan', plan: 'basic', yearly: false }).get('[data-testid="register-intent"]')
    expect(monthly.text()).toContain('₪89')
    expect(monthly.text()).toContain('pricing.subscription.billed_monthly')
  })

  it('mentions a trial only when the plan matrix has one', () => {
    state.flags.plans = { ...MATRIX, trial: { days: 14, plans: { basic: { yearly: true, monthly: false } } } }

    expect(mountPanel({ kind: 'plan', plan: 'basic', yearly: true }).text())
      .toContain('auth.register.intent.plan_next_trial{"days":14}')
    expect(mountPanel({ kind: 'plan', plan: 'basic', yearly: false }).text())
      .not.toContain('plan_next_trial')
  })

  it('bridges an AI-assistant visitor to the AI builder only where it runs', () => {
    const card = mountPanel({ kind: 'ai', assistant: 'ChatGPT' }).get('[data-testid="register-intent"]')
    expect(card.text()).toContain('ChatGPT')
    expect(card.text()).toContain('auth.register.intent.ai_body')

    state.flags.ai_features = false
    expect(mountPanel({ kind: 'ai', assistant: 'ChatGPT' }).find('[data-testid="register-intent"]').exists()).toBe(false)
  })

  it('renders nothing without an intent', () => {
    expect(mountPanel(null).find('[data-testid="register-intent"]').exists()).toBe(false)
  })

  // Analytics counts cards visitors saw, not intents that resolved: a card
  // withheld for a missing template must not inflate the template cohort.
  it('reports a card once, and only a card that was shown', async () => {
    state.get.mockResolvedValue({ slug: 'health-declaration', name: 'הצהרת בריאות', creator_id: 7 })
    const wrapper = mountPanel({ kind: 'template', template: 'health-declaration' })
    await vi.waitFor(() => expect(wrapper.text()).toContain('הצהרת בריאות'))
    await wrapper.setProps({ intent: { kind: 'template', template: 'health-declaration' } })
    await flushPromises()

    expect(state.logEvent.mock.calls).toEqual([['register_intent_shown', { intent: 'template' }]])

    state.logEvent.mockReset()
    state.get.mockRejectedValue(new Error('404'))
    mountPanel({ kind: 'template', template: 'gone' })
    await flushPromises()
    state.flags.ai_features = false
    mountPanel({ kind: 'ai', assistant: 'ChatGPT' })
    await flushPromises()

    expect(state.logEvent).not.toHaveBeenCalled()
  })
})
