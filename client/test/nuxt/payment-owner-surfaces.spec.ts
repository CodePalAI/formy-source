// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { translateWith } from '../support/i18n'
import OpenPaymentStatus from '~/components/open/tables/components/OpenPaymentStatus.vue'
import SubmissionPaymentPanel from '~/components/payments/SubmissionPaymentPanel.vue'
import FormPaymentNotice from '~/components/payments/FormPaymentNotice.vue'
import { extraCellProps, resolveSubmissionFieldComponent } from '~/components/open/tables/submissionFieldComponents'
import { PAYMENT_ROW_KEY } from '~/lib/forms/payments/owner-payment.js'

/**
 * The owner's side of a payment: the chip in the table, the full record on
 * a response with what can be done about it, and the form page's word on
 * why a payment form cannot take responses. Cardcom and the API are stood in
 * for; what is checked is what the owner reads and can do.
 */

enableAutoUnmount(afterEach)

const alerts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
const owner = vi.hoisted(() => ({ check: vi.fn(), link: vi.fn(), cancel: vi.fn() }))
const requestUpgrade = vi.hoisted(() => vi.fn())
const openWorkspaceSettings = vi.hoisted(() => vi.fn())
const workspace = ref<Record<string, unknown>>({ id: 1, plan_tier: 'free' })

const t = (key: string, named?: Record<string, unknown>) => translateWith('he', key, named)
const say = (key: string, named?: Record<string, unknown>) => t(`payments.owner.${key}`, named)

vi.mock('~/api/payments', () => ({ paymentsApi: { owner } }))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => alerts }))
vi.mock('~/composables/useAppModals', () => ({ useAppModals: () => ({ openWorkspaceSettings }) }))
vi.mock('~/composables/usePlanFeatureGate', () => ({
  usePlanFeatureGate: () => ({ isAllowed: ref(false), requestUpgrade }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => workspace.value.id) }),
}))
vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t, locale: { __v_isRef: true, value: 'he' } }),
}))
vi.stubGlobal('useI18n', () => ({ t, locale: { __v_isRef: true, value: 'he' } }))

const stubs = {
  UButton: {
    inheritAttrs: false,
    props: ['label', 'disabled', 'loading', 'to', 'icon', 'color', 'variant', 'size'],
    emits: ['click'],
    template: `<a v-if="to" :href="typeof to === 'string' ? to : '#route'" v-bind="$attrs" @click.prevent="$emit('click', $event)"><slot>{{ label }}</slot></a>
      <button v-else type="button" :disabled="disabled || loading || undefined" :aria-busy="loading ? 'true' : undefined" v-bind="$attrs" @click="$emit('click', $event)"><slot>{{ label }}</slot></button>`,
  },
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
}

const mountWith = (component: unknown, props: Record<string, unknown>) => mount(component as never, {
  props: props as never,
  global: { stubs, mocks: { $t: t } },
})

const paid = {
  id: 'fp_1',
  provider: 'cardcom',
  status: 'paid',
  amount_minor: 18000,
  currency: 'ILS',
  max_installments: 3,
  product_name: 'סדנת קרמיקה',
  test_mode: false,
  paid_at: '2026-10-20T10:00:00Z',
  can_copy_link: false,
  can_cancel: false,
  paid: {
    transaction_id: '180000001',
    approval_number: '0012345',
    amount_minor: 18000,
    installments: 3,
    card_last4: '0008',
    card_brand: 'Visa',
    document_number: '1234',
    document_url: 'https://secure.cardcom.solutions/doc/1234',
  },
  issues: [],
}

const owing = {
  ...paid,
  status: 'awaiting_payment',
  amount_minor: 25000,
  paid_at: null,
  paid: null,
  can_copy_link: true,
  can_cancel: true,
  resume_expires_at: '2026-10-27T10:00:00Z',
}

const block = { id: 'pay', name: 'תשלום', type: 'payment', provider: 'cardcom' }

beforeEach(() => {
  vi.clearAllMocks()
  workspace.value = { id: 1, plan_tier: 'free' }
})

describe('the payment cell', () => {
  it('is the cell a provider block resolves to, fed the row\'s payment record', () => {
    const row = { name: 'דנה', [PAYMENT_ROW_KEY]: paid }

    expect(resolveSubmissionFieldComponent(block)).toBe(OpenPaymentStatus)
    expect(extraCellProps(block, row, { id: 1 })).toEqual({ payment: paid })
    expect(resolveSubmissionFieldComponent({ id: 'stripe', type: 'payment' })).not.toBe(OpenPaymentStatus)
  })

  it('shows where the payment stands and for how much', () => {
    const wrapper = mountWith(OpenPaymentStatus, { property: block, value: undefined, payment: paid })

    expect(wrapper.text()).toContain(say('status.paid'))
    expect(wrapper.text()).toContain('₪180')
    expect(wrapper.html()).not.toContain('object Object')
    expect(wrapper.html()).not.toContain('0008')
  })

  it('marks a paid response that has a charge to look at, in words a screen reader says', () => {
    const wrapper = mountWith(OpenPaymentStatus, {
      property: block,
      payment: { ...paid, issues: [{ type: 'duplicate_charge', transaction_id: '2', amount_minor: 18000 }] },
    })

    expect(wrapper.text()).toContain(say('status.paid'))
    expect(wrapper.find(`[aria-label="${say('attention')}"]`).exists()).toBe(true)
  })

  it('says a payment came through the test terminal', () => {
    const wrapper = mountWith(OpenPaymentStatus, { property: block, payment: { ...paid, test_mode: true } })

    expect(wrapper.text()).toContain(say('test_badge'))
  })

  it('stays empty for a response that owes nothing', () => {
    const wrapper = mountWith(OpenPaymentStatus, { property: block, payment: null })

    expect(wrapper.find('[data-testid="submission-payment-cell"]').exists()).toBe(false)
  })
})

describe('the payment on a response', () => {
  const panel = (payment: Record<string, unknown>, extra: Record<string, unknown> = {}) => mountWith(SubmissionPaymentPanel, {
    payment, formId: 7, submissionId: 42, canManage: true, ...extra,
  })

  it('lists what Cardcom confirmed, with no card number beyond its last four digits', () => {
    const text = panel(paid).text()

    expect(text).toContain('₪180')
    expect(text).toContain('180000001')
    expect(text).toContain('0012345')
    expect(text).toContain(say('panel.card_brand_last4', { brand: 'Visa', last4: '0008' }))
    expect(text).toContain('1234')
  })

  it('links to Cardcom\'s document only over https', () => {
    expect(panel(paid).find('a[href="https://secure.cardcom.solutions/doc/1234"]').exists()).toBe(true)

    const unsafe = panel({ ...paid, paid: { ...paid.paid, document_url: 'javascript:alert(1)' } })
    expect(unsafe.find('a[target="_blank"]').exists()).toBe(false)
    expect(unsafe.text()).toContain('1234')
  })

  it('offers nothing to do about a payment that came in', () => {
    const wrapper = panel(paid)

    expect(wrapper.find('[data-testid="submission-payment-copy-link"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="submission-payment-check"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="submission-payment-cancel"]').exists()).toBe(false)
  })

  it('lists each charge to look at', () => {
    const wrapper = panel({
      ...paid,
      issues: [{ type: 'duplicate_charge', transaction_id: '180000002', amount_minor: 18000 }],
    })

    expect(wrapper.find('[data-testid="submission-payment-issues"]').text())
      .toBe(say('panel.issue.duplicate_charge', { amount: '₪180', transaction: '180000002' }))
  })

  it('shows the owed amount and how long the payer has, and no actions to a viewer', () => {
    const wrapper = panel(owing, { canManage: false })

    expect(wrapper.text()).toContain('₪250')
    expect(wrapper.text()).toContain(say('panel.amount'))
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('copies the payer\'s link and keeps it in view to copy by hand', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...globalThis.navigator, clipboard: { writeText } })
    owner.link.mockResolvedValue({ url: 'https://formy.test/forms/ceramics?payment=abc' })
    const wrapper = panel(owing)

    await wrapper.get('[data-testid="submission-payment-copy-link"]').trigger('click')
    await flushPromises()

    expect(owner.link).toHaveBeenCalledWith(7, 42)
    expect(writeText).toHaveBeenCalledWith('https://formy.test/forms/ceramics?payment=abc')
    expect((wrapper.get('[data-testid="submission-payment-link"]').element as HTMLInputElement).value)
      .toBe('https://formy.test/forms/ceramics?payment=abc')
    expect(wrapper.text()).toContain(say('panel.link_copied'))
    vi.unstubAllGlobals()
    vi.stubGlobal('useI18n', () => ({ t, locale: { __v_isRef: true, value: 'he' } }))
  })

  it('refreshes the response when its payment can no longer be paid', async () => {
    owner.link.mockRejectedValue({ status: 409, data: { message: 'כבר לא ניתן לשלם' } })
    const wrapper = panel(owing)

    await wrapper.get('[data-testid="submission-payment-copy-link"]').trigger('click')
    await flushPromises()

    expect(alerts.error).toHaveBeenCalled()
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(wrapper.find('[data-testid="submission-payment-link"]').exists()).toBe(false)
  })

  it('asks Cardcom now, and shows its answer until the table catches up', async () => {
    owner.check.mockResolvedValue({ message: 'התשלום התקבל', payment: paid })
    const wrapper = panel(owing)

    await wrapper.get('[data-testid="submission-payment-check"]').trigger('click')
    await flushPromises()

    expect(owner.check).toHaveBeenCalledWith(7, 42)
    expect(alerts.success).toHaveBeenCalledWith('התשלום התקבל')
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(wrapper.text()).toContain('180000001')
  })

  it('cancels the request only after the owner confirms', async () => {
    owner.cancel.mockResolvedValue({ message: 'הבקשה בוטלה', payment: { ...owing, status: 'cancelled', can_copy_link: false, can_cancel: false } })
    const wrapper = panel(owing)

    await wrapper.get('[data-testid="submission-payment-cancel"]').trigger('click')
    expect(owner.cancel).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain(say('panel.cancel_question'))

    await wrapper.get('[data-testid="submission-payment-cancel-confirm-button"]').trigger('click')
    await flushPromises()

    expect(owner.cancel).toHaveBeenCalledWith(7, 42)
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(wrapper.find('[data-testid="payment-status-badge"]').attributes('data-status')).toBe('cancelled')
    expect(wrapper.find('[data-testid="submission-payment-cancel-confirm"]').exists()).toBe(false)
  })

  it('keeps the request when the owner thinks again, with Escape too', async () => {
    const wrapper = panel(owing)

    await wrapper.get('[data-testid="submission-payment-cancel"]').trigger('click')
    await wrapper.get('[data-testid="submission-payment-cancel-confirm"]').trigger('keydown', { key: 'Escape' })

    expect(wrapper.find('[data-testid="submission-payment-cancel-confirm"]').exists()).toBe(false)
    expect(owner.cancel).not.toHaveBeenCalled()
  })

  it('paints its cancel action in a red that reads as small text', () => {
    // Nuxt UI's error red measured 3.6:1 on the panel; red 700 is over 6:1.
    const wrapper = panel(owing)

    expect(wrapper.get('[data-testid="submission-payment-cancel"]').classes()).toContain('text-red-700')
  })
})

describe('the notice on a payment form\'s page', () => {
  const notice = (paymentState: Record<string, unknown> | null) => mountWith(FormPaymentNotice, {
    form: { id: 7, slug: 'ceramics', workspace_id: 1, payment_state: paymentState },
  })

  it('says nothing while the form takes payments', () => {
    expect(notice({ state: 'available', reason: null, test_mode: false }).find('[data-testid="form-payment-notice"]').exists())
      .toBe(false)
    expect(notice(null).find('[data-testid="form-payment-notice"]').exists()).toBe(false)
  })

  it('names why the form cannot take responses, with the step that fixes it', async () => {
    const plan = notice({ state: 'unavailable', reason: 'plan_required', test_mode: false })
    expect(plan.text()).toContain(say('form_notice.reasons.plan_required'))
    await plan.get('[data-testid="form-payment-notice-action"]').trigger('click')
    expect(requestUpgrade).toHaveBeenCalled()

    const invalid = notice({ state: 'unavailable', reason: 'connection_invalid', test_mode: false })
    expect(invalid.text()).toContain(say('form_notice.reasons.connection_invalid'))
    await invalid.get('[data-testid="form-payment-notice-action"]').trigger('click')
    expect(openWorkspaceSettings).toHaveBeenCalledWith('payments')

    const missing = notice({ state: 'unavailable', reason: 'no_connection', test_mode: false })
    expect(missing.text()).toContain(say('form_notice.reasons.no_connection'))
    expect(missing.find('[data-testid="form-payment-notice-action"]').exists()).toBe(true)
  })

  it('reads an unknown reason as payments being off', () => {
    const wrapper = notice({ state: 'unavailable', reason: 'something_new', test_mode: false })

    expect(wrapper.get('[data-testid="form-payment-notice"]').attributes('data-reason')).toBe('off')
    expect(wrapper.find('[data-testid="form-payment-notice-action"]').exists()).toBe(false)
  })

  it('reminds the owner that payments go to the test terminal', () => {
    const wrapper = notice({ state: 'available', reason: null, test_mode: true })

    expect(wrapper.text()).toContain(say('form_notice.test_title'))
    expect(wrapper.find('[data-testid="form-payment-notice-action"]').exists()).toBe(false)
  })
})
