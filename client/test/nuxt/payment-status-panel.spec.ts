// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PaymentStatusPanel from '~/components/open/forms/payments/PaymentStatusPanel.vue'
import { translateWith } from '../support/i18n'

/**
 * The payer's way through a payment, from the sent form to the verified
 * receipt. Cardcom's page and the API are stood in for; what is checked is
 * what the payer reads and can do in each state, and above all that a payer
 * whose payment may be on its way is never offered a second charge.
 */

const translate = (key: string, named?: Record<string, unknown>) => translateWith('he', key, named)
const say = (key: string, named?: Record<string, unknown>) => translate(`forms.payment.cardcom.flow.${key}`, named)

const { respondent, leavePageFor } = vi.hoisted(() => ({
  respondent: { show: vi.fn(), checkout: vi.fn(), verify: vi.fn() },
  leavePageFor: vi.fn(),
}))

vi.mock('~/api/payments', () => ({ paymentsApi: { respondent } }))
vi.mock('~/lib/forms/payments/respondent-payment.js', async importOriginal => ({
  ...await importOriginal<typeof import('~/lib/forms/payments/respondent-payment.js')>(),
  leavePageFor,
}))
vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }),
}))
vi.stubGlobal('useI18n', () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }))

const UButton = {
  name: 'UButton',
  inheritAttrs: false,
  props: ['type', 'disabled', 'loading', 'size', 'icon', 'color', 'to', 'target', 'external', 'variant', 'label'],
  emits: ['click'],
  template: `<a v-if="to" :href="to" :target="target" v-bind="$attrs" @click.prevent="$emit('click', $event)"><slot>{{ label }}</slot></a>
    <button v-else :type="type || 'button'" :disabled="disabled || undefined" :aria-busy="loading ? 'true' : undefined" v-bind="$attrs" @click="$emit('click', $event)"><slot>{{ label }}</slot></button>`,
}

const SLUG = 'ceramics'
// Repetitive on purpose: the public source archive's gitleaks scan reads a
// realistic-looking token assigned to TOKEN as a leaked key and blocks the deploy.
const TOKEN = 'pay_1111111111111111'
const CARDCOM_URL = 'https://secure.cardcom.solutions/External/LowProfile.aspx?LowProfileCode=abc'
const RESUME_KEY = `formy:payment-resume:${SLUG}`

const form = { title: 'סדנת קרמיקה', color: '#0E7490', border_radius: 'small', size: 'md' }

const owed = {
  required: true,
  status: 'awaiting_payment',
  token: TOKEN,
  amount_minor: 18000,
  currency: 'ILS',
  max_installments: 3,
  product_name: 'סדנת קרמיקה',
  test_mode: false,
  resume_expires_at: '2099-10-27T12:00:00Z',
}

const awaitingView = {
  status: 'awaiting_payment',
  can_pay: true,
  amount_minor: 18000,
  currency: 'ILS',
  product_name: 'סדנת קרמיקה',
  max_installments: 3,
  resume_expires_at: '2099-10-27T12:00:00Z',
  last_attempt: null,
}

const paidView = {
  ...awaitingView,
  status: 'paid',
  can_pay: false,
  paid: {
    paid_at: '2026-10-20T12:00:00Z',
    installments: 3,
    transaction_id: '987654',
    card_last4: '4580',
    document_number: '30012',
    document_url: 'https://secure.cardcom.solutions/Interface/GetDocument.aspx?id=30012',
  },
  ending: { submitted_text: '<p>תודה!</p>', redirect: false },
}

function httpError(status: number, data: Record<string, unknown> | null = null) {
  return Object.assign(new Error(`HTTP ${status}`), { name: 'FetchError', status, response: { status, _data: data }, data })
}

const connectionLost = () => Object.assign(new Error('fetch failed'), { name: 'FetchError' })

const wrappers: ReturnType<typeof mount>[] = []

function mountPanel(props: Record<string, unknown>) {
  const wrapper = mount(PaymentStatusPanel, {
    attachTo: document.body,
    props: { form, slug: SLUG, token: TOKEN, framed: false, ...props },
    global: {
      mocks: { $t: translate },
      stubs: { Icon: true, UIcon: true, UButton },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

const stateOf = (wrapper: ReturnType<typeof mount>) => wrapper.get('[data-testid="payment-status"]').attributes('data-state')
const heading = (wrapper: ReturnType<typeof mount>) => wrapper.get('[data-testid="payment-status-heading"]').text()
const remembered = () => JSON.parse(localStorage.getItem(RESUME_KEY) ?? 'null')

function useClock() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  respondent.show.mockReset()
  respondent.checkout.mockReset()
  respondent.verify.mockReset()
  leavePageFor.mockReset()
  vi.spyOn(window.history, 'replaceState').mockImplementation(() => {})
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('just sent, on a page of its own', () => {
  it('goes on to Cardcom’s page, keeping the way back on this device', async () => {
    respondent.checkout.mockResolvedValue({ redirect_url: CARDCOM_URL })

    const wrapper = mountPanel({ entry: 'submit', payment: owed })
    await flushPromises()

    expect(respondent.checkout).toHaveBeenCalledExactlyOnceWith(SLUG, TOKEN, { newTab: false })
    expect(leavePageFor).toHaveBeenCalledExactlyOnceWith(CARDCOM_URL)
    expect(stateOf(wrapper)).toBe('opening')
    expect(heading(wrapper)).toBe(say('saved_title'))
    expect(wrapper.text()).toContain(say('redirecting'))
    expect(wrapper.get('[data-testid="payment-status-amount"]').text()).toContain('180')
    expect(remembered()).toMatchObject({ token: TOKEN, amountMinor: 18000, expiresAt: owed.resume_expires_at })
  })

  it('puts this payment, not an empty form, behind the back button', async () => {
    respondent.checkout.mockResolvedValue({ redirect_url: CARDCOM_URL })

    mountPanel({ entry: 'submit', payment: owed })
    await flushPromises()

    const address = vi.mocked(window.history.replaceState).mock.calls[0][2] as string
    expect(new URL(address).searchParams.get('payment')).toBe(TOKEN)
  })

  it('offers the page by hand when the browser does not leave', async () => {
    useClock()
    respondent.checkout.mockResolvedValue({ redirect_url: CARDCOM_URL })

    const wrapper = mountPanel({ entry: 'submit', payment: owed })
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.text()).not.toContain(say('not_redirected'))

    await vi.advanceTimersByTimeAsync(4000)

    expect(wrapper.text()).toContain(say('not_redirected'))
    expect(wrapper.get(`a[href="${CARDCOM_URL}"]`).text()).toBe(say('go_to_payment'))
  })

  it('never follows an address that is not https', async () => {
    respondent.checkout.mockResolvedValue({ redirect_url: 'javascript:alert(1)' })

    const wrapper = mountPanel({ entry: 'submit', payment: owed })
    await flushPromises()

    expect(leavePageFor).not.toHaveBeenCalled()
    expect(stateOf(wrapper)).toBe('open_failed')
  })

  it('picks up again when the browser restores the page from Cardcom’s back button', async () => {
    respondent.checkout.mockResolvedValue({ redirect_url: CARDCOM_URL })
    respondent.verify.mockResolvedValue({
      ...awaitingView,
      last_attempt: { status: 'open', created_at: new Date().toISOString() },
    })

    const wrapper = mountPanel({ entry: 'submit', payment: owed })
    await flushPromises()
    const restored = new Event('pageshow')
    Object.defineProperty(restored, 'persisted', { value: true })
    window.dispatchEvent(restored)
    await flushPromises()

    expect(stateOf(wrapper)).toBe('ready')
    expect(heading(wrapper)).toBe(say('ready_title'))
    // A page was opened minutes ago: the payer may have paid in it.
    expect(wrapper.text()).toContain(say('paid_already'))
    expect(wrapper.find('[data-testid="payment-check"]').exists()).toBe(true)
    expect(wrapper.emitted('paid')).toBeUndefined()
  })
})

describe('just sent, in a frame', () => {
  it('prepares the page behind a link to a new tab, then waits for the payment made there', async () => {
    useClock()
    respondent.checkout.mockResolvedValue({ redirect_url: CARDCOM_URL })
    respondent.show
      .mockResolvedValueOnce(awaitingView)
      .mockResolvedValueOnce(paidView)

    const wrapper = mountPanel({ entry: 'submit', payment: owed, framed: true })
    await vi.advanceTimersByTimeAsync(0)

    expect(respondent.checkout).toHaveBeenCalledExactlyOnceWith(SLUG, TOKEN, { newTab: true })
    expect(leavePageFor).not.toHaveBeenCalled()
    expect(stateOf(wrapper)).toBe('link')
    expect(heading(wrapper)).toBe(say('saved_title'))
    expect(document.activeElement?.getAttribute('data-testid')).toBe('payment-status-heading')
    const link = wrapper.get('[data-testid="payment-open-link"]')
    expect(link.attributes('href')).toBe(CARDCOM_URL)
    expect(link.attributes('target')).toBe('_blank')
    expect(link.text()).toContain(translate('forms.opens_in_new_tab'))

    await link.trigger('click')
    expect(stateOf(wrapper)).toBe('waiting')
    expect(heading(wrapper)).toBe(say('waiting_title'))
    expect(wrapper.get('[data-testid="payment-reopen-link"]').attributes('href')).toBe(CARDCOM_URL)

    await vi.advanceTimersByTimeAsync(5000)
    expect(stateOf(wrapper)).toBe('waiting')

    await vi.advanceTimersByTimeAsync(5000)
    expect(stateOf(wrapper)).toBe('paid')
    expect(heading(wrapper)).toBe(say('paid_title'))
    expect(wrapper.emitted('paid')).toEqual([[{ view: paidView, fresh: true }]])
    expect(remembered()).toBeNull()

    const receipt = wrapper.get('[data-testid="payment-receipt"]').text()
    expect(receipt).toContain('4580')
    expect(receipt).toContain('987654')
    expect(receipt).toContain('30012')
    expect(wrapper.get('[data-testid="payment-receipt-document"]').attributes('href')).toBe(paidView.paid.document_url)
  })

  it('says nothing changed when checked by hand too early', async () => {
    respondent.checkout.mockResolvedValue({ redirect_url: CARDCOM_URL })
    respondent.verify.mockResolvedValue(awaitingView)

    const wrapper = mountPanel({ entry: 'submit', payment: owed, framed: true })
    await flushPromises()
    await wrapper.get('[data-testid="payment-open-link"]').trigger('click')
    await wrapper.get('[data-testid="payment-check"]').trigger('click')
    await flushPromises()

    expect(stateOf(wrapper)).toBe('waiting')
    expect(wrapper.get('[role="status"]').text()).toBe(say('still_pending'))
  })
})

describe('back from Cardcom’s page', () => {
  it('confirms a payment the payer just made, asking again while Cardcom catches up', async () => {
    useClock()
    respondent.verify
      .mockResolvedValueOnce(awaitingView)
      .mockResolvedValueOnce(paidView)

    const wrapper = mountPanel({ entry: 'return', hint: 'success' })
    await vi.advanceTimersByTimeAsync(0)
    expect(stateOf(wrapper)).toBe('verifying')
    expect(heading(wrapper)).toBe(say('verifying_title'))

    await vi.advanceTimersByTimeAsync(1000)

    expect(stateOf(wrapper)).toBe('paid')
    expect(wrapper.emitted('paid')).toEqual([[{ view: paidView, fresh: true }]])
    expect(respondent.checkout).not.toHaveBeenCalled()
  })

  it('never offers a second payment while a success is unconfirmed', async () => {
    useClock()
    respondent.verify.mockResolvedValue(awaitingView)

    const wrapper = mountPanel({ entry: 'return', hint: 'success' })
    await vi.advanceTimersByTimeAsync(5000)
    expect(wrapper.get('[data-testid="payment-status-body"]').text()).toBe(say('verifying_slow'))

    await vi.advanceTimersByTimeAsync(60_000)

    expect(respondent.verify).toHaveBeenCalledTimes(9)
    expect(stateOf(wrapper)).toBe('pending')
    expect(heading(wrapper)).toBe(say('pending_title'))
    expect(wrapper.find('[data-testid="payment-pay"]').exists()).toBe(false)
    expect(respondent.checkout).not.toHaveBeenCalled()

    respondent.verify.mockResolvedValue(paidView)
    await wrapper.get('[data-testid="payment-check"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)

    expect(stateOf(wrapper)).toBe('paid')
    expect(wrapper.emitted('paid')).toEqual([[{ view: paidView, fresh: true }]])
  })

  it.each([
    ['failed', 'declined', 'declined_title', 'retry'],
    ['cancelled', 'cancelled', 'cancelled_title', 'back_to_payment'],
  ])('offers the page again after %s, and goes straight back to it', async (hint, state, title, action) => {
    respondent.verify.mockResolvedValue(awaitingView)
    respondent.checkout.mockResolvedValue({ redirect_url: CARDCOM_URL })

    const wrapper = mountPanel({ entry: 'return', hint })
    await flushPromises()

    expect(stateOf(wrapper)).toBe(state)
    expect(heading(wrapper)).toBe(say(title))
    expect(remembered()).toMatchObject({ token: TOKEN })
    const pay = wrapper.get('[data-testid="payment-pay"]')
    expect(pay.text()).toBe(say(action))

    await pay.trigger('click')
    await flushPromises()

    expect(respondent.checkout).toHaveBeenCalledExactlyOnceWith(SLUG, TOKEN, { newTab: false })
    expect(leavePageFor).toHaveBeenCalledExactlyOnceWith(CARDCOM_URL)
  })

  it('keeps a new tab’s next attempt in a tab of its own', async () => {
    respondent.verify.mockResolvedValue(awaitingView)
    respondent.checkout.mockResolvedValue({ redirect_url: CARDCOM_URL })

    const wrapper = mountPanel({ entry: 'return', hint: 'failed', newTab: true })
    await flushPromises()
    await wrapper.get('[data-testid="payment-pay"]').trigger('click')
    await flushPromises()

    expect(respondent.checkout).toHaveBeenCalledExactlyOnceWith(SLUG, TOKEN, { newTab: true })
  })

  it('tells a paid payer in a new tab they can close it', async () => {
    respondent.verify.mockResolvedValue(paidView)

    const wrapper = mountPanel({ entry: 'return', hint: 'success', newTab: true })
    await flushPromises()

    expect(stateOf(wrapper)).toBe('paid')
    expect(wrapper.get('[data-testid="payment-close-tab"]').text()).toBe(say('close_tab'))
  })
})

describe('on the payment’s own link', () => {
  it('says it is already paid, and forgets it on this device', async () => {
    localStorage.setItem(RESUME_KEY, JSON.stringify({ token: TOKEN }))
    respondent.verify.mockResolvedValue(paidView)

    const wrapper = mountPanel({ entry: 'return' })
    await flushPromises()

    expect(stateOf(wrapper)).toBe('already_paid')
    expect(heading(wrapper)).toBe(say('already_paid_title'))
    expect(wrapper.emitted('paid')).toEqual([[{ view: paidView, fresh: false }]])
    expect(remembered()).toBeNull()
  })

  it.each([
    ['in_review', 'in_review', 'in_review_title'],
    ['expired', 'expired', 'expired_title'],
    ['cancelled', 'withdrawn', 'withdrawn_title'],
  ])('says so for a payment %s, and offers no payment', async (status, state, title) => {
    respondent.verify.mockResolvedValue({ ...awaitingView, status, can_pay: false })

    const wrapper = mountPanel({ entry: 'return' })
    await flushPromises()

    expect(stateOf(wrapper)).toBe(state)
    expect(heading(wrapper)).toBe(say(title))
    expect(wrapper.find('[data-testid="payment-pay"]').exists()).toBe(false)
  })

  it('says it cannot find a payment the server does not know', async () => {
    localStorage.setItem(RESUME_KEY, JSON.stringify({ token: TOKEN }))
    respondent.verify.mockRejectedValue(httpError(404, { message: 'Not found.' }))

    const wrapper = mountPanel({ entry: 'return' })
    await flushPromises()

    expect(stateOf(wrapper)).toBe('not_found')
    expect(heading(wrapper)).toBe(say('not_found_title'))
    expect(remembered()).toBeNull()
  })

  it('says the check failed, and offers a check rather than a payment, when the server cannot be reached', async () => {
    respondent.verify.mockRejectedValue(connectionLost())

    const wrapper = mountPanel({ entry: 'return' })
    await flushPromises()

    expect(stateOf(wrapper)).toBe('check_failed')
    expect(heading(wrapper)).toBe(say('check_failed_title'))
    expect(wrapper.find('[data-testid="payment-pay"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="payment-check"]').exists()).toBe(true)
  })
})

describe('when the payment page cannot be opened', () => {
  it.each([
    [503, 'payment_paused', 'unavailable', 'unavailable_title'],
    [422, 'payment_unavailable', 'unavailable', 'unavailable_title'],
    [429, 'payment_attempts_exhausted', 'exhausted', 'exhausted_title'],
  ])('explains a %s %s in the payer’s words, with no payment button', async (status, code, state, title) => {
    respondent.checkout.mockRejectedValue(httpError(status, { code, message: 'אי אפשר לשלם בטופס הזה כרגע.' }))

    const wrapper = mountPanel({ entry: 'submit', payment: owed })
    await flushPromises()

    expect(stateOf(wrapper)).toBe(state)
    expect(heading(wrapper)).toBe(say(title))
    expect(wrapper.find('[data-testid="payment-pay"]').exists()).toBe(false)
    expect(leavePageFor).not.toHaveBeenCalled()
  })

  it('tells a dropped connection from a refusal, and offers another try', async () => {
    respondent.checkout.mockRejectedValue(connectionLost())

    const wrapper = mountPanel({ entry: 'submit', payment: owed })
    await flushPromises()

    expect(stateOf(wrapper)).toBe('open_failed')
    expect(wrapper.get('[data-testid="payment-status-body"]').text()).toBe(say('open_failed_offline'))
    expect(wrapper.get('[data-testid="payment-pay"]').text()).toBe(say('retry'))
  })

  it('asks the server what happened when the payment is no longer payable', async () => {
    respondent.checkout.mockRejectedValue(httpError(409, { code: 'payment_not_payable', status: 'paid' }))
    respondent.verify.mockResolvedValue(paidView)

    const wrapper = mountPanel({ entry: 'resume', payment: awaitingView })
    await flushPromises()

    expect(stateOf(wrapper)).toBe('already_paid')
    expect(wrapper.emitted('paid')).toEqual([[{ view: paidView, fresh: false }]])
  })
})

describe('picked up from this device', () => {
  it('goes straight on to Cardcom’s page', async () => {
    respondent.checkout.mockResolvedValue({ redirect_url: CARDCOM_URL })

    const wrapper = mountPanel({ entry: 'resume', payment: awaitingView })
    await flushPromises()

    expect(heading(wrapper)).toBe(say('opening_title'))
    expect(leavePageFor).toHaveBeenCalledExactlyOnceWith(CARDCOM_URL)
  })
})
