// @vitest-environment nuxt
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import LookupActions from '../../components/backoffice/lookup/LookupActions.vue'

/**
 * Gifting a plan from the support desk.
 *
 * The button used to hand out exactly one thing — 14 days of Pro — so there was
 * nothing to get wrong. Now a moderator picks the plan and the length, and the
 * request is built from those choices, so these tests care about the three ways
 * that goes wrong in practice: the wrong plan reaching the server, a number
 * from a `type="number"` box arriving as a string, and an amount left over from
 * a unit with a larger ceiling being submitted against a smaller one.
 */
const { offerMock, successMock } = vi.hoisted(() => ({
  offerMock: vi.fn(),
  successMock: vi.fn(),
}))

vi.mock('~/api/admin', () => ({
  adminApi: {
    offerPlanSubscription: offerMock,
    sendPasswordResetEmail: vi.fn(),
    sendVerificationEmail: vi.fn(),
    blockUser: vi.fn(),
    unblockUser: vi.fn(),
    disableTwoFactor: vi.fn(),
    clearUserCache: vi.fn(),
  },
}))

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string) => key,
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.stubGlobal('useI18n', i18nStub)
mockNuxtImport('useAlert', () => () => ({ success: successMock, error: vi.fn() }))
mockNuxtImport('useRuntimeConfig', () => () => ({ public: { clarityProjectId: null } }))

const user = { id: 77, name: 'רות לוי', email: 'ruth@example.test' }

const stubs = {
  ImpersonateUser: { template: '<span />' },
  UButton: {
    props: ['loading', 'disabled'],
    template: '<button v-bind="$attrs" :disabled="disabled"><slot /></button>',
  },
  UIcon: { props: ['name'], template: '<span class="icon" />' },
  UAlert: {
    props: ['title', 'description'],
    template: '<div v-bind="$attrs"><strong>{{ title }}</strong><p>{{ description }}</p></div>',
  },
  UInput: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<input v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
  },
  USelect: {
    props: ['modelValue', 'items'],
    emits: ['update:modelValue'],
    template: '<select v-bind="$attrs" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="i in items" :key="i.value" :value="i.value">{{ i.label }}</option></select>',
  },
  LookupConfirm: {
    name: 'LookupConfirm',
    props: ['open', 'title', 'subject', 'consequence', 'busy', 'error', 'requireReason'],
    emits: ['update:open', 'confirm'],
    template: '<div v-if="open" class="confirm"><span class="confirm-error">{{ error }}</span><slot name="fields" /></div>',
  },
}

function mountActions(context = {}) {
  return mount(LookupActions, {
    props: { user, context },
    global: { stubs },
  })
}

async function openGiftDialog(wrapper: ReturnType<typeof mountActions>) {
  await wrapper.find('[data-testid="lookup-action-grant-plan"]').trigger('click')
  await flushPromises()
  return wrapper
}

function confirm(wrapper: ReturnType<typeof mountActions>) {
  wrapper.findComponent({ name: 'LookupConfirm' }).vm.$emit('confirm', '')
  return flushPromises()
}

beforeEach(() => {
  vi.clearAllMocks()
  offerMock.mockResolvedValue({ message: 'sent', user })
})

describe('gifting a plan from the lookup tab', () => {
  it('defaults to one month of Pro', async () => {
    const wrapper = await openGiftDialog(mountActions())

    expect(wrapper.find('[data-testid="lookup-grant-plan-tier"]').element.value).toBe('pro')
    expect(wrapper.find('[data-testid="lookup-grant-plan-amount"]').element.value).toBe('1')
    expect(wrapper.find('[data-testid="lookup-grant-plan-unit"]').element.value).toBe('month')

    await confirm(wrapper)

    expect(offerMock).toHaveBeenCalledWith({
      user_id: 77,
      tier: 'pro',
      duration_amount: 1,
      duration_unit: 'month',
    })
  })

  it('sends whichever plan the operator picked, not just Pro', async () => {
    const wrapper = await openGiftDialog(mountActions())

    await wrapper.find('[data-testid="lookup-grant-plan-tier"]').setValue('enterprise')
    await confirm(wrapper)

    expect(offerMock).toHaveBeenCalledWith(expect.objectContaining({ tier: 'enterprise' }))
  })

  it('offers every grantable tier and no unpaid one', async () => {
    const wrapper = await openGiftDialog(mountActions())
    const values = wrapper.find('[data-testid="lookup-grant-plan-tier"]')
      .findAll('option')
      .map((option) => option.element.value)

    expect(values).toEqual(['lite', 'basic', 'pro', 'enterprise'])
  })

  it('sends the amount as a number, even though the input hands back a string', async () => {
    const wrapper = await openGiftDialog(mountActions())

    await wrapper.find('[data-testid="lookup-grant-plan-unit"]').setValue('day')
    await wrapper.find('[data-testid="lookup-grant-plan-amount"]').setValue('15')
    await confirm(wrapper)

    expect(offerMock).toHaveBeenCalledWith(expect.objectContaining({
      duration_amount: 15,
      duration_unit: 'day',
    }))
  })

  it('clamps an amount left over from a longer unit instead of sending it', async () => {
    const wrapper = await openGiftDialog(mountActions())

    // 200 is a legal number of days but far past the 24-month ceiling.
    await wrapper.find('[data-testid="lookup-grant-plan-unit"]').setValue('day')
    await wrapper.find('[data-testid="lookup-grant-plan-amount"]').setValue('200')
    await wrapper.find('[data-testid="lookup-grant-plan-unit"]').setValue('month')
    await confirm(wrapper)

    expect(offerMock).toHaveBeenCalledWith(expect.objectContaining({
      duration_amount: 24,
      duration_unit: 'month',
    }))
  })

  it('falls back to 1 rather than sending an empty amount', async () => {
    const wrapper = await openGiftDialog(mountActions())

    await wrapper.find('[data-testid="lookup-grant-plan-amount"]').setValue('')
    await confirm(wrapper)

    expect(offerMock).toHaveBeenCalledWith(expect.objectContaining({ duration_amount: 1 }))
  })

  it('applies a duration preset in one click', async () => {
    const wrapper = await openGiftDialog(mountActions())

    // Presets are rendered in order: 2 weeks, 1 month, 3 months.
    const presets = wrapper.findAll('[data-testid="lookup-grant-plan-fields"] button')
    await presets[0].trigger('click')
    await confirm(wrapper)

    expect(offerMock).toHaveBeenCalledWith(expect.objectContaining({
      duration_amount: 2,
      duration_unit: 'week',
    }))
  })

  it('keeps the dialog open with the server message when the offer is refused', async () => {
    offerMock.mockRejectedValue({ status: 422, data: { message: 'משך ההענקה המקסימלי הוא 24 חודשים.' } })

    const wrapper = await openGiftDialog(mountActions())
    await confirm(wrapper)

    expect(wrapper.find('.confirm').exists()).toBe(true)
    expect(wrapper.find('.confirm-error').text()).toBe('משך ההענקה המקסימלי הוא 24 חודשים.')
    expect(successMock).not.toHaveBeenCalled()
  })

  it('warns before gifting a plan to someone who was already on the checkout page', async () => {
    const wrapper = await openGiftDialog(mountActions({
      checkout_intent: { count: 3, last_at: '2026-09-20T15:40:13+00:00' },
    }))

    const warning = wrapper.find('[data-testid="lookup-grant-plan-checkout-intent"]')
    expect(warning.exists()).toBe(true)
    expect(warning.text()).toContain('admin.backoffice.lookup.grant_plan_checkout_intent_title')
  })

  it('shows no warning for someone who never looked at a price', async () => {
    const wrapper = await openGiftDialog(mountActions({ checkout_intent: null }))

    expect(wrapper.find('[data-testid="lookup-grant-plan-checkout-intent"]').exists()).toBe(false)
  })
})
