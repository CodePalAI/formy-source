// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import PaymentReturnView from '~/components/open/forms/payments/PaymentReturnView.vue'
import PaymentResumeBanner from '~/components/open/forms/payments/PaymentResumeBanner.vue'
import PaymentRedirectNotice from '~/components/open/forms/payments/PaymentRedirectNotice.vue'
import PaymentPreviewNote from '~/components/open/forms/payments/PaymentPreviewNote.vue'
import PaymentTestRibbon from '~/components/open/forms/payments/PaymentTestRibbon.vue'
import { translateWith } from '../support/i18n'

/**
 * What surrounds the payment step for the payer: the page they come back to
 * from Cardcom's, the offer to finish a payment left on this device, the
 * form's own redirect once paid, the note a preview shows instead of a
 * payment, and the test-terminal ribbon.
 */

const translate = (key: string, named?: Record<string, unknown>) => translateWith('he', key, named)

const { respondent, leavePageFor, confetti } = vi.hoisted(() => ({
  respondent: { show: vi.fn(), checkout: vi.fn(), verify: vi.fn() },
  leavePageFor: vi.fn(),
  confetti: vi.fn(),
}))

vi.mock('~/api/payments', () => ({ paymentsApi: { respondent } }))
vi.mock('~/lib/forms/payments/respondent-payment.js', async importOriginal => ({
  ...await importOriginal<typeof import('~/lib/forms/payments/respondent-payment.js')>(),
  leavePageFor,
}))
vi.mock('~/composables/useConfetti', () => ({ useConfetti: () => ({ play: confetti }) }))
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
    <button v-else :type="type || 'button'" :disabled="disabled || undefined" v-bind="$attrs" @click="$emit('click', $event)"><slot>{{ label }}</slot></button>`,
}

const UAlert = {
  name: 'UAlert',
  inheritAttrs: false,
  props: ['color', 'variant', 'icon', 'close', 'title', 'description'],
  emits: ['update:open'],
  template: `<div role="alert" v-bind="$attrs">
    <slot name="description">{{ description }}</slot>
    <slot name="actions" />
    <button v-if="close" type="button" data-testid="alert-close" :aria-label="close['aria-label']" @click="$emit('update:open', false)">×</button>
  </div>`,
}

// The message is the key's; the amount is the component's own markup.
const I18nT = {
  name: 'I18nT',
  props: ['keypath', 'tag'],
  template: '<span :data-keypath="keypath"><slot name="amount" /></span>',
}

const SuccessPage = {
  name: 'FormSuccessPage',
  props: ['form', 'endingText', 'submittedPdfUrl', 'autofocus', 'showIcon'],
  emits: ['restart'],
  template: `<div data-testid="success-page" :data-ending="endingText" :data-autofocus="String(autofocus)" :data-show-icon="String(showIcon)">
    <button data-testid="success-restart" @click="$emit('restart')">again</button>
  </div>`,
}

const stubs = { Icon: true, UIcon: true, UButton, UAlert, FormSuccessPage: SuccessPage }
const components = { 'i18n-t': I18nT }

const SLUG = 'ceramics'
// Repetitive on purpose: the public source archive's gitleaks scan reads a
// realistic-looking token assigned to TOKEN as a leaked key and blocks the deploy.
const TOKEN = 'pay_1111111111111111'
const RESUME_KEY = `formy:payment-resume:${SLUG}`
const RETURN_KEY = `formy:payment-return:${SLUG}`

const pageForm = { title: 'סדנת קרמיקה', color: '#0E7490', border_radius: 'small', size: 'md' }

const awaitingView = {
  status: 'awaiting_payment',
  can_pay: true,
  amount_minor: 18000,
  currency: 'ILS',
  product_name: 'סדנת קרמיקה',
  max_installments: 3,
  resume_expires_at: '2099-10-27T12:00:00Z',
  last_attempt: null,
  test_mode: false,
}

const paidView = {
  ...awaitingView,
  status: 'paid',
  can_pay: false,
  paid: { paid_at: '2026-10-20T12:00:00Z', installments: 1, transaction_id: '987654', card_last4: '4580' },
  ending: { submitted_text: '<p>תודה, נתראה בסדנה!</p>', redirect: false, confetti_on_submission: true },
}

function httpError(status: number, data: Record<string, unknown> | null = null) {
  return Object.assign(new Error(`HTTP ${status}`), { name: 'FetchError', status, response: { status, _data: data }, data })
}

const connectionLost = () => Object.assign(new Error('fetch failed'), { name: 'FetchError' })

const wrappers: { unmount: () => void }[] = []

function track<T extends { unmount: () => void }>(wrapper: T): T {
  wrappers.push(wrapper)
  return wrapper
}

async function mountReturn(props: Record<string, unknown>) {
  const wrapper = await mountSuspended(PaymentReturnView, {
    props: { slug: SLUG, token: TOKEN, pageForm, ...props },
    global: { mocks: { $t: translate }, stubs, components },
  })
  return track(wrapper)
}

const stateOf = (wrapper: { get: (selector: string) => { attributes: (name: string) => string | undefined } }) =>
  wrapper.get('[data-testid="payment-status"]').attributes('data-state')

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  respondent.show.mockReset()
  respondent.checkout.mockReset()
  respondent.verify.mockReset()
  leavePageFor.mockReset()
  confetti.mockReset()
  vi.spyOn(window.history, 'replaceState').mockImplementation(() => {})
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('back from Cardcom’s page', () => {
  it('shows the receipt and the form’s own ending once paid, and keeps it for a reload', async () => {
    respondent.verify.mockResolvedValue(paidView)

    const wrapper = await mountReturn({ hint: 'success' })
    await flushPromises()

    expect(stateOf(wrapper)).toBe('paid')
    const ending = wrapper.get('[data-testid="success-page"]')
    expect(ending.attributes('data-ending')).toBe('<p>תודה, נתראה בסדנה!</p>')
    // The receipt holds the focus and the tick; the ending follows it.
    expect(ending.attributes('data-autofocus')).toBe('false')
    expect(ending.attributes('data-show-icon')).toBe('false')
    expect(confetti).toHaveBeenCalledOnce()
    // A reload comes back to the receipt, not to an empty form inviting a
    // second response, and neither celebrates nor counts it again.
    expect(JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? 'null')).toEqual({ token: TOKEN, hint: null, newTab: false })
    expect(wrapper.emitted('paid')).toEqual([[{ view: paidView, fresh: true }]])
  })

  it('celebrates nothing for a payment that was already paid', async () => {
    respondent.verify.mockResolvedValue(paidView)

    const wrapper = await mountReturn({ hint: null })
    await flushPromises()

    expect(stateOf(wrapper)).toBe('already_paid')
    expect(wrapper.find('[data-testid="success-page"]').exists()).toBe(true)
    expect(confetti).not.toHaveBeenCalled()
    expect(wrapper.emitted('paid')).toEqual([[{ view: paidView, fresh: false }]])
  })

  it('takes the payer on to the form’s own address, after the receipt', async () => {
    respondent.verify.mockResolvedValue({
      ...paidView,
      ending: { redirect: true, redirect_url: 'https://example.co.il/thanks' },
    })

    const wrapper = await mountReturn({ hint: 'success' })
    await flushPromises()

    expect(wrapper.find('[data-testid="payment-redirect"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="payment-redirect-now"]').attributes('href')).toBe('https://example.co.il/thanks')
    expect(wrapper.find('[data-testid="success-page"]').exists()).toBe(false)
  })

  it('leaves the ending to the form in the frame when paid in a tab of its own', async () => {
    respondent.verify.mockResolvedValue(paidView)

    const wrapper = await mountReturn({ hint: 'success', newTab: true })
    await flushPromises()

    expect(stateOf(wrapper)).toBe('paid')
    expect(wrapper.find('[data-testid="success-page"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="payment-close-tab"]').exists()).toBe(true)
    expect(confetti).not.toHaveBeenCalled()
    expect(JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? 'null')).toMatchObject({ newTab: true })
  })

  it.each([
    ['expired', { ...awaitingView, status: 'expired', can_pay: false }],
    ['withdrawn', { ...awaitingView, status: 'cancelled', can_pay: false }],
  ])('lets a reload show the form again once the payment is %s', async (_state, answer) => {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({ token: TOKEN, hint: 'success', newTab: false }))
    respondent.verify.mockResolvedValue(answer)

    const wrapper = await mountReturn({ hint: null })
    await flushPromises()

    expect(stateOf(wrapper)).toBe(_state)
    expect(sessionStorage.getItem(RETURN_KEY)).toBeNull()
  })

  it('takes its look from the payment when the form itself did not load', async () => {
    respondent.verify.mockResolvedValue({
      ...awaitingView,
      test_mode: true,
      form: { title: 'יוגה בפארק', color: '#7C3AED', layout_rtl: true },
    })

    const wrapper = await mountReturn({ hint: null, pageForm: null })
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('יוגה בפארק')
    expect(wrapper.get('[data-testid="payment-return"]').attributes('style')).toContain('--form-color: #7C3AED')
    expect(wrapper.find('[data-testid="payment-test-ribbon"]').exists()).toBe(true)
    expect(stateOf(wrapper)).toBe('ready')
  })
})

describe('a payment left unfinished on this device', () => {
  function mountBanner() {
    return track(mount(PaymentResumeBanner, {
      props: { slug: SLUG },
      global: { mocks: { $t: translate }, stubs, components },
    }))
  }

  function leaveUnpaid(record: Record<string, unknown> = {}) {
    localStorage.setItem(RESUME_KEY, JSON.stringify({ token: TOKEN, amountMinor: 18000, expiresAt: '2099-10-27T12:00:00Z', ...record }))
  }

  it('is offered once the server confirms it can still be paid', async () => {
    leaveUnpaid()
    respondent.show.mockResolvedValue(awaitingView)

    const wrapper = mountBanner()
    await flushPromises()

    expect(respondent.show).toHaveBeenCalledExactlyOnceWith(SLUG, TOKEN)
    const banner = wrapper.get('[data-testid="payment-resume-banner"]')
    expect(banner.get('[data-keypath]').attributes('data-keypath')).toBe('forms.payment.cardcom.resume.text')
    expect(banner.get('bdi').text()).toBe('₪180')
    expect(wrapper.get('[data-testid="alert-close"]').attributes('aria-label')).toBe(translate('forms.payment.cardcom.resume.dismiss'))

    await wrapper.get('[data-testid="payment-resume-action"]').trigger('click')
    expect(wrapper.emitted('resume')).toEqual([[{ token: TOKEN, view: awaitingView }]])
  })

  it('says so plainly when the amount is unknown', async () => {
    leaveUnpaid({ amountMinor: null })
    respondent.show.mockResolvedValue({ ...awaitingView, amount_minor: null })

    const wrapper = mountBanner()
    await flushPromises()

    expect(wrapper.get('[data-testid="payment-resume-banner"]').text()).toContain(translate('forms.payment.cardcom.resume.text_plain'))
  })

  it('can be put away', async () => {
    leaveUnpaid()
    respondent.show.mockResolvedValue(awaitingView)

    const wrapper = mountBanner()
    await flushPromises()
    await wrapper.get('[data-testid="alert-close"]').trigger('click')

    expect(wrapper.find('[data-testid="payment-resume-banner"]').exists()).toBe(false)
    // Still kept: the payer may want it next time.
    expect(localStorage.getItem(RESUME_KEY)).not.toBeNull()
  })

  it.each([
    ['paid', () => respondent.show.mockResolvedValue(paidView)],
    ['in review', () => respondent.show.mockResolvedValue({ ...awaitingView, status: 'in_review', can_pay: false })],
    ['unknown to the server', () => respondent.show.mockRejectedValue(httpError(404))],
  ])('is dropped once %s', async (_case, answer) => {
    leaveUnpaid()
    answer()

    const wrapper = mountBanner()
    await flushPromises()

    expect(wrapper.find('[data-testid="payment-resume-banner"]').exists()).toBe(false)
    expect(localStorage.getItem(RESUME_KEY)).toBeNull()
  })

  it.each([
    ['offline', connectionLost],
    ['the server is busy', () => httpError(503, { code: 'payment_paused' })],
  ])('keeps quiet, and keeps the record, when %s', async (_case, failure) => {
    leaveUnpaid()
    respondent.show.mockRejectedValue(failure())

    const wrapper = mountBanner()
    await flushPromises()

    expect(wrapper.find('[data-testid="payment-resume-banner"]').exists()).toBe(false)
    expect(localStorage.getItem(RESUME_KEY)).not.toBeNull()
  })

  it('asks nothing when nothing was left unfinished', async () => {
    const wrapper = mountBanner()
    await flushPromises()

    expect(respondent.show).not.toHaveBeenCalled()
    expect(wrapper.html()).not.toContain('payment-resume-banner')
  })
})

describe('the form’s own redirect, once paid', () => {
  const THANKS_URL = 'https://example.co.il/thanks'

  function mountNotice(url: string) {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    return track(mount(PaymentRedirectNotice, {
      attachTo: document.body,
      props: { form: pageForm, url },
      global: { mocks: { $t: translate }, stubs },
    }))
  }

  it('counts down long enough to choose to stay, and says so once', async () => {
    const wrapper = mountNotice(THANKS_URL)
    await flushPromises()

    expect(wrapper.get('[data-testid="payment-redirect-countdown"]').text())
      .toBe(translate('forms.payment.cardcom.redirect.countdown', { count: 20 }))
    const announcement = wrapper.get('[role="status"]').text()
    expect(announcement).toBe(translate('forms.payment.cardcom.redirect.countdown', { count: 20 }))

    await vi.advanceTimersByTimeAsync(19_000)
    expect(leavePageFor).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="payment-redirect-countdown"]').text())
      .toBe(translate('forms.payment.cardcom.redirect.countdown', { count: 1 }))
    // Not read out every second.
    expect(wrapper.get('[role="status"]').text()).toBe(announcement)

    await vi.advanceTimersByTimeAsync(1_000)
    expect(leavePageFor).toHaveBeenCalledExactlyOnceWith(THANKS_URL)
  })

  it('stays when asked, and moves the focus on to the way forward', async () => {
    const wrapper = mountNotice(THANKS_URL)
    await flushPromises()

    await wrapper.get('[data-testid="payment-redirect-stay"]').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(leavePageFor).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="payment-redirect-countdown"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="payment-redirect-stay"]').exists()).toBe(false)
    expect(document.activeElement?.getAttribute('data-testid')).toBe('payment-redirect-now')
    expect(wrapper.get('[data-testid="payment-redirect-now"]').attributes('href')).toBe(THANKS_URL)
  })

  it.each(['javascript:alert(1)', 'data:text/html,hi', ''])('never follows %j', async (url) => {
    const wrapper = mountNotice(url)
    await flushPromises()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(wrapper.find('[data-testid="payment-redirect"]').exists()).toBe(false)
    expect(leavePageFor).not.toHaveBeenCalled()
  })
})

describe('around the payment', () => {
  it('tells a preview what the published form would charge, and that nothing was', () => {
    const wrapper = track(mount(PaymentPreviewNote, {
      props: { amountMinor: 18050 },
      global: { mocks: { $t: translate }, stubs, components },
    }))

    expect(wrapper.get('[data-keypath]').attributes('data-keypath')).toBe('forms.payment.cardcom.preview_note')
    expect(wrapper.get('bdi').text()).toBe('₪180.50')
    expect(translate('forms.payment.cardcom.preview_note', { amount: '₪180.50' })).toContain('₪180.50')
  })

  it('warns on a test terminal that no card is charged', () => {
    const wrapper = track(mount(PaymentTestRibbon, { global: { mocks: { $t: translate }, stubs } }))

    expect(wrapper.text()).toBe(translate('forms.payment.cardcom.test_ribbon'))
  })
})
