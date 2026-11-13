// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, reactive, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import CardcomPaymentOptions from '~/components/open/forms/fields/components/CardcomPaymentOptions.vue'
import { translateWith } from '../support/i18n'

/**
 * The Cardcom block's settings panel, mounted for real.
 *
 * Its pieces are covered by `cardcom-block.test.ts` and the editor wiring by
 * a source-pattern test, but neither runs the `<script setup>`: a call on an
 * undefined composable, or a computed that throws on the first render, would
 * pass both and break the editor for every form with a payment block (see
 * `phone-input-renders.spec.ts`). So the panel is mounted in each state an
 * owner can open it in: before the plan includes payments, with payments
 * available and nothing connected, and with a terminal connected.
 */

const translate = (key: string, named?: Record<string, unknown>) => translateWith('he', key, named)

const workspace = ref<Record<string, unknown>>({})
const flags = ref<Record<string, unknown>>({})
const requestUpgrade = vi.fn()
const listConnections = vi.fn()
const alertActions = { success: vi.fn(), error: vi.fn(), warning: vi.fn() }
const wrappers: ReturnType<typeof mount>[] = []

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/usePlanFeatureGate', () => ({
  usePlanFeatureGate: () => ({ isAllowed: { value: false }, requestUpgrade }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string, fallback: unknown = false) => flags.value[key] ?? fallback,
  useFeatureFlagRef: (key: string, fallback: unknown = false) => computed(() => flags.value[key] ?? fallback),
}))
vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({ list: () => ({ data: ref([]) }) }),
}))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => alertActions }))
vi.mock('~/composables/useAuthFlow', () => ({
  useIsAuthenticated: () => ({ isAuthenticated: ref(true) }),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  handlePlanLimitError: () => false,
  openPlanLimitUpgrade: vi.fn(),
}))
vi.mock('~/lib/audit/track', () => ({ trackAuditEvent: vi.fn() }))
vi.mock('~/api/payments', () => ({
  paymentsApi: {
    connections: {
      list: (...args: unknown[]) => listConnections(...args),
      create: vi.fn(),
      update: vi.fn(),
      check: vi.fn(),
      delete: vi.fn(),
    },
  },
}))

const CONNECTED = {
  id: '0b5d7c3e-8a51-4c1f-9a39-6f1f0d1e2a77',
  provider: 'cardcom',
  label: 'הסטודיו של דנה',
  account_identifier: '123456',
  status: 'verified',
  accepts_payments: true,
  is_test: false,
}

const stubs = {
  Icon: true,
  UIcon: true,
  USkeleton: { template: '<div data-stub="skeleton" />' },
  UBadge: { template: '<span class="u-badge"><slot /></span>' },
  UButton: {
    props: ['label', 'loading', 'disabled', 'to'],
    emits: ['click'],
    template: '<button type="button" :disabled="disabled" @click="$emit(\'click\', $event)"><slot />{{ label }}</button>',
  },
  UAlert: {
    props: ['title', 'description', 'actions'],
    template: '<div class="u-alert"><strong>{{ title }}</strong><p>{{ description }}</p><button v-for="action in actions || []" :key="action.label" type="button" @click="action.onClick && action.onClick()">{{ action.label }}</button></div>',
  },
  // Renders its body only while open, as the real dialog does.
  UModal: {
    props: ['open', 'title', 'description'],
    template: '<div v-if="open" role="dialog" :aria-label="title"><h2>{{ title }}</h2><p>{{ description }}</p><slot name="body" /></div>',
  },
  SelectInput: {
    props: ['name', 'label'],
    template: '<div class="select-input" :data-name="name">{{ label }}</div>',
  },
  FlatSelectInput: {
    props: ['name', 'label'],
    template: '<div class="flat-select-input" :data-name="name">{{ label }}</div>',
  },
  OptionSelectorInput: {
    props: ['name', 'label'],
    template: '<div class="option-selector-input" :data-name="name">{{ label }}</div>',
  },
}

function cardcomBlock(overrides: Record<string, unknown> = {}) {
  return reactive({
    id: 'pay',
    name: 'תשלום',
    type: 'payment',
    provider: 'cardcom',
    connection_id: null,
    amount_source: 'fixed',
    amount: null,
    amount_field_id: null,
    option_prices: {},
    max_installments: 1,
    product_name: '',
    document: { mode: null },
    prefill: {},
    ...overrides,
  })
}

function mountPanel(field = cardcomBlock()) {
  const form = reactive({
    id: 42,
    slug: 'yoga-workshop',
    title: 'סדנת יוגה',
    workspace_id: 7,
    properties: [{ id: 'full_name', name: 'שם מלא', type: 'text' }, field],
  })
  const wrapper = mount(CardcomPaymentOptions, {
    props: { field, form },
    global: { mocks: { $t: translate }, stubs },
  })
  wrappers.push(wrapper)
  return { wrapper, field }
}

const statusCard = (wrapper: ReturnType<typeof mount>) => wrapper.get('[data-testid="cardcom-payment-status"]')
const buttonNamed = (wrapper: ReturnType<typeof mount>, text: string) => wrapper.findAll('button')
  .find(button => button.text().includes(text))

beforeEach(() => {
  setActivePinia(createPinia())
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  flags.value = {}
  requestUpgrade.mockReset()
  listConnections.mockReset()
  listConnections.mockResolvedValue({ data: [] })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('Cardcom payment settings, before the plan includes payments', () => {
  beforeEach(() => {
    workspace.value = { id: 7, plan_tier: 'free', is_admin: true, payments_state: 'plan_required' }
  })

  it('mounts and says what the plan needs, with the upgrade as its action', async () => {
    const { wrapper } = mountPanel()
    await flushPromises()

    expect(statusCard(wrapper).attributes('data-state')).toBe('plan_required')
    expect(statusCard(wrapper).text()).toContain(translate('plan_limits.scenarios.form_payments.title'))

    const upgrade = buttonNamed(wrapper, translate('plan_limits.scenarios.form_payments.cta'))
    expect(upgrade).toBeDefined()
    await upgrade!.trigger('click')
    expect(requestUpgrade).toHaveBeenCalledTimes(1)

    // Connecting is for a plan that includes payments.
    expect(buttonNamed(wrapper, 'חיבור קארדקום')).toBeUndefined()
  })

  it('offers the partner link only once it is configured', async () => {
    const { wrapper } = mountPanel()
    await flushPromises()
    expect(wrapper.text()).not.toContain('אין לכם עדיין חשבון סליקה בקארדקום?')
    wrapper.unmount()
    wrappers.splice(0)

    flags.value = { 'payments.cardcom_partner_url': 'https://www.cardcom.solutions/partners/formy' }
    const configured = mountPanel()
    await flushPromises()
    expect(configured.wrapper.text()).toContain('אין לכם עדיין חשבון סליקה בקארדקום?')
  })
})

describe('Cardcom payment settings, with payments available and nothing connected', () => {
  beforeEach(() => {
    workspace.value = { id: 7, plan_tier: 'lite', is_admin: true, payments_state: 'available' }
  })

  it('mounts, lists what is missing, and opens the connect dialog in place', async () => {
    const { wrapper } = mountPanel()
    await flushPromises()

    expect(listConnections).toHaveBeenCalledWith(7)
    expect(statusCard(wrapper).attributes('data-state')).toBe('incomplete')
    expect(statusCard(wrapper).text()).toContain('חיבור לקארדקום')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)

    await buttonNamed(wrapper, 'חיבור קארדקום')!.trigger('click')
    await flushPromises()

    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.attributes('aria-label')).toBe('חיבור מסוף קארדקום')
    expect(dialog.text()).toContain('מספר מסוף')
    expect(dialog.text()).toContain('שם משתמש API (API Name)')
  })

  it('tells a member who is not an admin who can connect it', async () => {
    workspace.value = { ...workspace.value, is_admin: false }
    const { wrapper } = mountPanel()
    await flushPromises()

    expect(wrapper.text()).toContain('בקשו ממנהל סביבת העבודה לחבר אותו')
    expect(buttonNamed(wrapper, 'חיבור קארדקום')).toBeUndefined()
  })

  it('offers to try again when the connections fail to load', async () => {
    listConnections.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }))
    const { wrapper } = mountPanel()
    await flushPromises()

    expect(wrapper.text()).toContain('טעינת החיבורים לקארדקום נכשלה.')
    listConnections.mockResolvedValueOnce({ data: [CONNECTED] })
    await buttonNamed(wrapper, 'לנסות שוב')!.trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="cardcom-payment-connection"]').exists()).toBe(true)
  })
})

describe('Cardcom payment settings, with a terminal connected', () => {
  beforeEach(() => {
    workspace.value = { id: 7, plan_tier: 'lite', is_admin: true, payments_state: 'available' }
    listConnections.mockResolvedValue({ data: [CONNECTED] })
  })

  it('takes the only terminal and says what the respondent will pay', async () => {
    const { wrapper, field } = mountPanel(cardcomBlock({ amount: '180', document: { mode: 'none' } }))
    await flushPromises()

    expect(field.connection_id).toBe(CONNECTED.id)
    const connection = wrapper.get('[data-testid="cardcom-payment-connection"]')
    expect(connection.text()).toContain('הסטודיו של דנה')
    expect(connection.text()).toContain('123456')

    expect(statusCard(wrapper).attributes('data-state')).toBe('ready')
    expect(statusCard(wrapper).text()).toContain('₪180')
    expect(statusCard(wrapper).text()).toContain('בלי מסמך מקארדקום')
  })

  it('keeps listing what is missing until the block is complete', async () => {
    const { wrapper } = mountPanel()
    await flushPromises()

    expect(statusCard(wrapper).attributes('data-state')).toBe('incomplete')
    expect(statusCard(wrapper).text()).toContain('סכום')
    expect(statusCard(wrapper).text()).toContain('מסמך לתשלום')
    expect(statusCard(wrapper).text()).not.toContain('חיבור לקארדקום')
  })

  it('tells the owner a terminal Cardcom has not confirmed yet can already take payments', async () => {
    listConnections.mockResolvedValue({ data: [{ ...CONNECTED, status: 'pending', accepts_payments: true }] })
    const { wrapper } = mountPanel(cardcomBlock({ connection_id: CONNECTED.id, amount: '180', document: { mode: 'none' } }))
    await flushPromises()

    expect(wrapper.text()).toContain('קארדקום עוד לא אישרו את פרטי החיבור, אבל הטופס כבר יכול לגבות דרכו.')
    expect(wrapper.find('.u-alert').exists()).toBe(false)
  })

  it('says what broke when Cardcom refused the stored details, and opens its fix', async () => {
    listConnections.mockResolvedValue({
      data: [{ ...CONNECTED, status: 'invalid', accepts_payments: false, last_error_code: 'wrong_api_name' }],
    })
    const { wrapper } = mountPanel(cardcomBlock({ connection_id: CONNECTED.id, amount: '180', document: { mode: 'none' } }))
    await flushPromises()

    expect(statusCard(wrapper).attributes('data-state')).toBe('connection')
    expect(wrapper.get('.u-alert').text()).toContain('החיבור הפסיק לעבוד')

    await buttonNamed(wrapper, 'עדכון הפרטים')!.trigger('click')
    await flushPromises()

    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.attributes('aria-label')).toContain('עדכון הפרטים של')
    expect(dialog.attributes('aria-label')).toContain('הסטודיו של דנה')
    // Updating keeps the terminal and asks only for the new API name.
    expect(dialog.text()).toContain('שם המשתמש החדש (API Name)')
    expect(dialog.text()).not.toContain('מספר מסוף')
  })
})
