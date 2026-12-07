// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'
import Payments from '~/components/workspaces/settings/Payments.vue'
import CardcomPartnerCta from '~/components/payments/CardcomPartnerCta.vue'

enableAutoUnmount(afterEach)

const actions = vi.hoisted(() => ({
  upgrade: vi.fn(), warning: vi.fn(), success: vi.fn(), error: vi.fn(), confirm: vi.fn(), planLimit: vi.fn(),
}))
const connectionsApi = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), update: vi.fn(), check: vi.fn(), delete: vi.fn(),
}))
const tracked = vi.hoisted(() => vi.fn())
const workspace = ref<Record<string, unknown>>({})
const flags = {
  'payments.cardcom_partner_url': ref<string | null>(null),
  'payments.cardcom_partner_benefit': ref(false),
}
const authenticated = ref(true)
const t = (key: string, params?: Record<string, unknown>) => translateWith('en', key, params)

const PARTNER_URL = 'https://secure.cardcom.solutions/partner/formy'

const verified = {
  id: 'c-1', provider: 'cardcom', label: 'קארדקום · מסוף 1000', account_identifier: '1000', environment: 'test',
  is_test: true, status: 'verified', accepts_payments: true, last_checked_at: '2026-10-20T10:05:00Z',
  last_error_code: null, invalid_since: null, forms_count: 2, created_at: '2026-10-20T10:00:00Z',
}

vi.mock('~/api/payments', () => ({ paymentsApi: { connections: connectionsApi } }))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => workspace.value.id) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: () => true,
  useFeatureFlagRef: (name: keyof typeof flags, fallback: unknown = null) => flags[name] ?? ref(fallback),
}))
vi.mock('~/composables/usePlanLimitUpgrade', async (importOriginal) => {
  const original = await importOriginal<typeof import('~/composables/usePlanLimitUpgrade')>()
  return { ...original, openPlanLimitUpgrade: actions.upgrade, handlePlanLimitError: actions.planLimit }
})
vi.mock('~/composables/useAlert', () => ({ useAlert: () => actions }))
vi.mock('~/composables/useAuthFlow', () => ({ useIsAuthenticated: () => ({ isAuthenticated: authenticated }) }))
vi.mock('~/lib/audit/track', () => ({ trackAuditEvent: tracked }))
vi.mock('~/composables/useAppModals', () => ({ useAppModals: () => ({ openSubscriptionModal: vi.fn() }) }))

const stubs = {
  UButton: {
    inheritAttrs: false,
    props: ['label', 'disabled', 'loading', 'to', 'type', 'target', 'rel'],
    emits: ['click', 'auxclick'],
    template: `<a v-if="to" :href="to" :target="target" :rel="rel" @click.prevent="$emit('click', $event)" @auxclick="$emit('auxclick', $event)"><slot /></a>
      <button v-else :type="type || 'button'" :disabled="disabled || loading" @click="$emit('click', $event)"><slot />{{ label }}</button>`,
  },
  UAlert: {
    props: ['title', 'description', 'actions'],
    template: '<aside><h5>{{ title }}</h5><p>{{ description }}</p><button v-for="action in actions" :key="action.label" @click="action.onClick">{{ action.label }}</button></aside>',
  },
  UModal: {
    props: ['open', 'title'],
    emits: ['update:open'],
    template: '<div v-if="open" role="dialog" :aria-label="title"><h2>{{ title }}</h2><slot name="body" /><footer><slot name="footer" /></footer></div>',
  },
  TextInput: {
    props: ['form', 'name', 'label', 'disabled', 'id', 'modelValue'],
    emits: ['update:modelValue', 'input-filled'],
    template: `<label :for="id">{{ label }}
      <input :id="id" :name="name" :value="form ? form[name] : modelValue" :disabled="disabled"
        :aria-invalid="form && form.errors.has(name) ? 'true' : null"
        @input="form ? (form[name] = $event.target.value) : $emit('update:modelValue', $event.target.value)" />
      <span v-if="form && form.errors.has(name)" class="field-error">{{ form.errors.get(name) }}</span></label>`,
  },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  UIcon: true,
  USkeleton: true,
  UTooltip: { template: '<span><slot /></span>' },
  TrackClick: { template: '<span><slot /></span>' },
}

function useWorkspace(overrides: Record<string, unknown> = {}, tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers = 'lite') {
  workspace.value = {
    id: 7, is_admin: true, plan_tier: tier,
    features: { ...FALLBACK_PLAN_MATRIX.tiers[tier].features },
    payments_state: 'available', has_payment_connections: false, can_use_payment_test_terminal: false,
    ...overrides,
  }
}

function render() {
  return mount(Payments, { global: { stubs } })
}

type Wrapper = ReturnType<typeof render>

function button(wrapper: Wrapper, text: string) {
  return wrapper.findAll('button').find(candidate => candidate.text().trim() === text)
}

async function fill(wrapper: Wrapper, name: string, value: string) {
  await wrapper.get(`input[name="${name}"]`).setValue(value)
}

async function submit(wrapper: Wrapper) {
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  useWorkspace()
  flags['payments.cardcom_partner_url'].value = null
  flags['payments.cardcom_partner_benefit'].value = false
  authenticated.value = true
  Object.values(actions).forEach(action => action.mockReset())
  Object.values(connectionsApi).forEach(action => action.mockReset())
  tracked.mockReset()
  actions.planLimit.mockReturnValue(false)
  connectionsApi.list.mockResolvedValue({ data: [] })
  vi.stubGlobal('useI18n', () => ({ t, locale: ref('en') }))
})
afterEach(() => vi.unstubAllGlobals())

describe('payments tab: what each state shows', () => {
  it('opens the connect form when nothing is connected', async () => {
    const wrapper = render()
    await flushPromises()

    expect(connectionsApi.list).toHaveBeenCalledWith(7)
    expect(wrapper.text()).toContain('חיבור מסוף קארדקום')
    expect(wrapper.find('input[name="terminal_number"]').exists()).toBe(true)
    expect(wrapper.find('input[name="api_name"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('איפה מוצאים את הפרטים?')
    expect(wrapper.text()).toContain('₪1')
    // No partner link configured: the second path is not there at all.
    expect(wrapper.findComponent(CardcomPartnerCta).html()).toBe('<!--v-if-->')
    expect(wrapper.text()).not.toContain('אין לכם עדיין חשבון סליקה בקארדקום?')
  })

  it('offers the partner link under the connect form once it is configured', async () => {
    flags['payments.cardcom_partner_url'].value = PARTNER_URL
    const wrapper = render()
    await flushPromises()

    expect(wrapper.text()).toContain('אין לכם עדיין חשבון סליקה בקארדקום?')
    expect(wrapper.text()).toContain('חזרתם עם חשבון? חברו אותו כאן')
    expect(wrapper.text()).toContain('קישור שותפים: Formy עשויה לקבל עמלה מקארדקום.')
    // The benefit line waits for Cardcom's confirmation.
    expect(wrapper.text()).not.toContain('תנאי סליקה מוזלים')
  })

  it('on a plan without payments, leads with the upgrade and offers the partner link second (change A)', async () => {
    useWorkspace({ payments_state: 'plan_required' }, 'free')
    flags['payments.cardcom_partner_url'].value = PARTNER_URL
    const wrapper = render()
    await flushPromises()

    expect(connectionsApi.list).not.toHaveBeenCalled()
    expect(wrapper.find('form').exists()).toBe(false)
    const upgrade = button(wrapper, t('plan_limits.scenarios.form_payments.cta'))!
    expect(upgrade).toBeDefined()
    expect(wrapper.text()).toContain('אין לכם עדיין חשבון סליקה בקארדקום?')
    // Connecting needs Lite, so there is nothing to come back to here.
    expect(wrapper.text()).not.toContain('חזרתם עם חשבון? חברו אותו כאן')
    // Upgrade first, partner link after it.
    const html = wrapper.html()
    expect(html.indexOf(t('plan_limits.scenarios.form_payments.cta'))).toBeLessThan(html.indexOf('אין לכם עדיין חשבון סליקה בקארדקום?'))

    await upgrade.trigger('click')
    expect(actions.upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'form_payments', feature: 'redirect_url', target_plan: 'lite' }),
      expect.anything(),
    )
  })

  it('on a plan without payments and no partner link, shows only the upgrade', async () => {
    useWorkspace({ payments_state: 'plan_required' }, 'free')
    const wrapper = render()
    await flushPromises()

    expect(button(wrapper, t('plan_limits.scenarios.form_payments.cta'))).toBeDefined()
    expect(wrapper.text()).not.toContain('אין לכם עדיין חשבון סליקה בקארדקום?')
  })

  it('shows no partner link and no form when payments are off', async () => {
    useWorkspace({ payments_state: 'off' })
    flags['payments.cardcom_partner_url'].value = PARTNER_URL
    const wrapper = render()
    await flushPromises()

    expect(connectionsApi.list).not.toHaveBeenCalled()
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('אין לכם עדיין חשבון סליקה בקארדקום?')
  })

  it('keeps stored connections disconnectable when payments are off', async () => {
    useWorkspace({ payments_state: 'off', has_payment_connections: true })
    connectionsApi.list.mockResolvedValue({ data: [verified] })
    connectionsApi.delete.mockResolvedValue({ message: 'החיבור לקארדקום נותק.' })
    const wrapper = render()
    await flushPromises()

    expect(wrapper.text()).toContain('תשלומים בטפסים מושבתים כרגע')
    expect(button(wrapper, 'בדיקת חיבור')).toBeUndefined()
    expect(button(wrapper, 'עדכון פרטים')).toBeUndefined()

    await button(wrapper, 'ניתוק')!.trigger('click')
    await flushPromises()
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('2 טפסים גובים תשלום דרך החיבור הזה')
    await dialog.findAll('button').find(candidate => candidate.text() === 'ניתוק')!.trigger('click')
    await flushPromises()

    expect(connectionsApi.delete).toHaveBeenCalledWith(7, 'c-1')
    expect(actions.success).toHaveBeenCalledWith('החיבור לקארדקום נותק.')
    expect(wrapper.text()).not.toContain('קארדקום · מסוף 1000')
  })
})

describe('payments tab: connecting', () => {
  it('catches empty and malformed values before calling Cardcom', async () => {
    const wrapper = render()
    await flushPromises()

    await submit(wrapper)
    expect(connectionsApi.create).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('הזינו את מספר המסוף.')
    expect(wrapper.text()).toContain('הזינו את שם המשתמש (API Name).')

    await fill(wrapper, 'terminal_number', '12ab')
    await fill(wrapper, 'api_name', 'שם בעברית')
    await submit(wrapper)
    expect(connectionsApi.create).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('מספר המסוף מכיל ספרות בלבד, עד 9 ספרות.')
    expect(wrapper.text()).toContain('בלי רווחים ובלי עברית')
  })

  it('connects, shows the new card and no longer shows the empty form', async () => {
    connectionsApi.create.mockResolvedValue({ message: 'קארדקום מחובר. מעכשיו אפשר להוסיף תשלום לטפסים.', data: { ...verified, is_test: false, forms_count: 0 } })
    const wrapper = render()
    await flushPromises()

    await fill(wrapper, 'terminal_number', ' 1000 ')
    await fill(wrapper, 'api_name', ' MyKey ')
    await submit(wrapper)

    expect(connectionsApi.create).toHaveBeenCalledWith(7, { provider: 'cardcom', terminal_number: '1000', api_name: 'MyKey' })
    expect(actions.success).toHaveBeenCalledWith('קארדקום מחובר. מעכשיו אפשר להוסיף תשלום לטפסים.')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.text()).toContain('קארדקום · מסוף 1000')
    expect(wrapper.text()).toContain('מחובר')
    expect(wrapper.text()).toContain('עדיין אף טופס לא גובה תשלום דרך החיבור הזה.')
    expect(button(wrapper, 'חיבור מסוף נוסף')).toBeDefined()
  })

  it('puts a refused API name under its field', async () => {
    connectionsApi.create.mockRejectedValue({
      statusCode: 422,
      data: {
        message: 'שם המשתמש (API Name) או מספר המסוף לא נכונים. העתיקו אותם שוב מקארדקום ונסו שנית.',
        outcome: 'invalid',
        reason: 'wrong_api_name',
        errors: { api_name: ['שם המשתמש (API Name) או מספר המסוף לא נכונים. העתיקו אותם שוב מקארדקום ונסו שנית.'] },
      },
    })
    const wrapper = render()
    await flushPromises()

    await fill(wrapper, 'terminal_number', '1000')
    await fill(wrapper, 'api_name', 'Wrong')
    await submit(wrapper)

    expect(wrapper.get('input[name="api_name"]').attributes('aria-invalid')).toBe('true')
    expect(wrapper.get('.field-error').text()).toContain('העתיקו אותם שוב מקארדקום')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(actions.success).not.toHaveBeenCalled()
  })

  it('says to retry when Cardcom does not answer', async () => {
    connectionsApi.create.mockRejectedValue({
      statusCode: 422,
      data: { message: 'לא הצלחנו להגיע לקארדקום. נסו שוב בעוד דקה.', outcome: 'inconclusive', reason: 'network' },
    })
    const wrapper = render()
    await flushPromises()

    await fill(wrapper, 'terminal_number', '1000')
    await fill(wrapper, 'api_name', 'MyKey')
    await submit(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toBe('לא הצלחנו להגיע לקארדקום. נסו שוב בעוד דקה.')
  })

  it('points at the existing card when the terminal is already connected', async () => {
    useWorkspace({ has_payment_connections: true })
    connectionsApi.list.mockResolvedValue({ data: [{ ...verified, is_test: false }] })
    connectionsApi.create.mockRejectedValue({
      statusCode: 422,
      data: {
        message: 'המסוף הזה כבר מחובר בסביבת העבודה.',
        outcome: 'conflict',
        reason: 'already_connected',
        errors: { terminal_number: ['המסוף הזה כבר מחובר בסביבת העבודה.'] },
        connection_id: 'c-1',
      },
    })
    const wrapper = render()
    await flushPromises()

    await button(wrapper, 'חיבור מסוף נוסף')!.trigger('click')
    await flushPromises()
    await fill(wrapper, 'terminal_number', '1000')
    await fill(wrapper, 'api_name', 'MyKey')
    await submit(wrapper)

    expect(wrapper.text()).toContain('המסוף הזה כבר מחובר בסביבת העבודה.')
    await button(wrapper, 'מעבר לחיבור הקיים')!.trigger('click')
    await flushPromises()
    expect(wrapper.find('form').exists()).toBe(false)
  })

  it('hands a plan denial to the upgrade prompt instead of the form', async () => {
    actions.planLimit.mockReturnValue(true)
    connectionsApi.create.mockRejectedValue({ statusCode: 403, data: { type: 'plan_limit', code: 'form_payments' } })
    const wrapper = render()
    await flushPromises()

    await fill(wrapper, 'terminal_number', '1000')
    await fill(wrapper, 'api_name', 'MyKey')
    await submit(wrapper)

    expect(actions.planLimit).toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('lets staff prefill the public test terminal, never its API name', async () => {
    useWorkspace({ can_use_payment_test_terminal: true })
    const wrapper = render()
    await flushPromises()

    expect(wrapper.text()).toContain('לצוות Formy בלבד')
    await button(wrapper, 'מילוי מסוף הבדיקות')!.trigger('click')
    expect((wrapper.get('input[name="terminal_number"]').element as HTMLInputElement).value).toBe('1000')
    expect((wrapper.get('input[name="api_name"]').element as HTMLInputElement).value).toBe('')
  })

  it('hides the test terminal path from customers', async () => {
    const wrapper = render()
    await flushPromises()

    expect(wrapper.text()).not.toContain('לצוות Formy בלבד')
  })
})

describe('payments tab: a connected terminal', () => {
  beforeEach(() => {
    useWorkspace({ has_payment_connections: true })
  })

  it('shows the test badge, the terminal and never the API name', async () => {
    connectionsApi.list.mockResolvedValue({ data: [verified] })
    const wrapper = render()
    await flushPromises()

    expect(wrapper.text()).toContain('מסוף בדיקה · לא גובה כסף')
    expect(wrapper.text()).toContain('2 טפסים גובים תשלום דרך החיבור הזה.')
    expect(wrapper.text()).toContain('שמור')
    // The partner link is for people without Cardcom.
    flags['payments.cardcom_partner_url'].value = PARTNER_URL
    await flushPromises()
    expect(wrapper.text()).not.toContain('אין לכם עדיין חשבון סליקה בקארדקום?')
  })

  it('explains a broken connection and opens the update form on its action', async () => {
    connectionsApi.list.mockResolvedValue({ data: [{ ...verified, status: 'invalid', last_error_code: 'wrong_api_name' }] })
    connectionsApi.update.mockResolvedValue({ message: 'הפרטים עודכנו ונבדקו מול קארדקום.', data: verified })
    const wrapper = render()
    await flushPromises()

    expect(wrapper.text()).toContain('צריך לעדכן פרטים')
    expect(wrapper.text()).toContain('כנראה שהמפתח הוחלף או נמחק בקארדקום')

    await button(wrapper, 'עדכון פרטים')!.trigger('click')
    await flushPromises()
    expect(wrapper.find('input[name="terminal_number"]').exists()).toBe(false)
    await fill(wrapper, 'api_name', 'NewKey')
    await submit(wrapper)

    expect(connectionsApi.update).toHaveBeenCalledWith(7, 'c-1', { api_name: 'NewKey' })
    expect(actions.success).toHaveBeenCalledWith('הפרטים עודכנו ונבדקו מול קארדקום.')
    expect(wrapper.text()).toContain('מחובר')
    expect(wrapper.text()).not.toContain('צריך לעדכן פרטים')
  })

  it('records a refused check on the card and keeps a timeout off it', async () => {
    connectionsApi.list.mockResolvedValue({ data: [verified] })
    connectionsApi.check
      .mockRejectedValueOnce({
        statusCode: 422,
        data: { message: 'לא הצלחנו להגיע לקארדקום. נסו שוב בעוד דקה.', outcome: 'inconclusive', reason: 'network', data: verified },
      })
      .mockRejectedValueOnce({
        statusCode: 422,
        data: {
          message: 'שם המשתמש (API Name) או מספר המסוף לא נכונים.',
          outcome: 'invalid',
          reason: 'wrong_api_name',
          errors: { api_name: ['שם המשתמש (API Name) או מספר המסוף לא נכונים.'] },
          data: { ...verified, status: 'invalid', last_error_code: 'wrong_api_name' },
        },
      })
    const wrapper = render()
    await flushPromises()

    await button(wrapper, 'בדיקת חיבור')!.trigger('click')
    await flushPromises()
    expect(actions.warning).toHaveBeenCalledWith('לא הצלחנו להגיע לקארדקום. נסו שוב בעוד דקה.')
    expect(wrapper.text()).toContain('מחובר')

    await button(wrapper, 'בדיקת חיבור')!.trigger('click')
    await flushPromises()
    expect(actions.warning).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('צריך לעדכן פרטים')
  })

  it('renames a connection', async () => {
    connectionsApi.list.mockResolvedValue({ data: [verified] })
    connectionsApi.update.mockResolvedValue({ message: 'השם נשמר.', data: { ...verified, label: 'הסטודיו' } })
    const wrapper = render()
    await flushPromises()

    await button(wrapper, 'שינוי שם')!.trigger('click')
    await wrapper.get('input[name="payment_connection_label_c-1"]').setValue('הסטודיו')
    await button(wrapper, 'שמירה')!.trigger('click')
    await flushPromises()

    expect(connectionsApi.update).toHaveBeenCalledWith(7, 'c-1', { label: 'הסטודיו' })
    expect(wrapper.text()).toContain('הסטודיו')
  })
})

describe('partner link (CardcomPartnerCta)', () => {
  function renderCta(props: Record<string, unknown> = {}) {
    return mount(CardcomPartnerCta, { props: { surface: 'workspace_settings', ...props }, global: { stubs } })
  }

  it('renders nothing without a configured https link', async () => {
    expect(renderCta().html()).toBe('<!--v-if-->')
    flags['payments.cardcom_partner_url'].value = 'http://insecure.example/signup'
    expect(renderCta().html()).toBe('<!--v-if-->')
  })

  it('opens the configured link as is, sponsored, in a new tab, and counts a signed-in click once', async () => {
    flags['payments.cardcom_partner_url'].value = PARTNER_URL
    const wrapper = renderCta()
    const link = wrapper.get('a')

    expect(link.attributes('href')).toBe(PARTNER_URL)
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toBe('sponsored noopener noreferrer')
    expect(link.text()).toContain('(נפתח בלשונית חדשה)')

    await link.trigger('click')
    await link.trigger('click')
    expect(tracked).toHaveBeenCalledTimes(1)
    expect(tracked).toHaveBeenCalledWith('integration.cardcom_partner_link_opened', { properties: { surface: 'workspace_settings' } })
  })

  it('sends nothing for a guest', async () => {
    flags['payments.cardcom_partner_url'].value = PARTNER_URL
    authenticated.value = false
    const wrapper = renderCta({ surface: 'integration_page' })

    await wrapper.get('a').trigger('click')
    expect(tracked).not.toHaveBeenCalled()
  })

  it('shows the benefit line only once Cardcom confirmed it', () => {
    flags['payments.cardcom_partner_url'].value = PARTNER_URL
    expect(renderCta().text()).not.toContain('תנאי סליקה מוזלים')
    flags['payments.cardcom_partner_benefit'].value = true
    expect(renderCta().text()).toContain('פתיחת חשבון דרך Formy מזכה בתנאי סליקה מוזלים.')
  })

  it('offers the way back only where connecting is possible', async () => {
    flags['payments.cardcom_partner_url'].value = PARTNER_URL
    expect(renderCta().text()).not.toContain('חזרתם עם חשבון?')
    const wrapper = renderCta({ showReturnLink: true })
    await button(wrapper, 'חזרתם עם חשבון? חברו אותו כאן')!.trigger('click')
    expect(wrapper.emitted('connect')).toHaveLength(1)
  })
})
