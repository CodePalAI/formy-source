import { describe, it, expect, vi } from 'vitest'
import {
  STATE,
  addressWithoutPayment,
  checkoutFailure,
  dropPaymentReturn,
  forgetPayment,
  isPaymentToken,
  isSafeCheckoutUrl,
  isSettled,
  keepPaymentReturn,
  keptPaymentReturn,
  offersPayment,
  paidReceipt,
  paymentPageUrl,
  paymentResumeKey,
  paymentReturnFromQuery,
  paymentReturnKey,
  recentlyOpened,
  rememberPayment,
  rememberedPayment,
  returnState,
  settlePayment,
} from '../../lib/forms/payments/respondent-payment.js'
import {
  owedPaymentMinor,
  sendingLeadsToPayment,
  usePaymentSubmitLabel,
} from '../../lib/forms/payments/payment-submit-label.js'

/**
 * The payer's side of a payment. The server alone says whether a payment
 * happened; these decide which words the payer reads and what they can do
 * next, and must never offer a second charge while a first may be on its way.
 */

// Repetitive on purpose: the public source archive's gitleaks scan reads a
// realistic-looking token assigned to TOKEN as a leaked key and blocks the deploy.
const TOKEN = 'pay_1111111111111111'
const OTHER_TOKEN = 'pay_2222222222222222'

const awaiting = (extra = {}) => ({ status: 'awaiting_payment', can_pay: true, ...extra })

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)) },
    removeItem: (key: string) => { values.delete(key) },
  }
}

function blockedStorage() {
  const fail = () => { throw new DOMException('blocked', 'SecurityError') }
  return { getItem: fail, setItem: fail, removeItem: fail }
}

function httpError(status: number, data: Record<string, unknown> | null = null) {
  return Object.assign(new Error(`HTTP ${status}`), { name: 'FetchError', status, response: { status, _data: data }, data })
}

describe('isPaymentToken', () => {
  it('accepts the tokens the API routes accept', () => {
    expect(isPaymentToken(TOKEN)).toBe(true)
    expect(isPaymentToken('a'.repeat(128))).toBe(true)
  })

  it('refuses anything that could not be one', () => {
    for (const value of ['', 'short', 'a'.repeat(129), 'has space in it 1234', 'slash/in/the/token/', null, 42]) {
      expect(isPaymentToken(value)).toBe(false)
    }
  })
})

describe('paymentReturnFromQuery', () => {
  it('reads the token, the way back and the tab flag', () => {
    expect(paymentReturnFromQuery({ payment: TOKEN, r: 'success', tab: '1' }))
      .toEqual({ token: TOKEN, hint: 'success', newTab: true })
    expect(paymentReturnFromQuery({ payment: TOKEN, r: 'cancelled' }))
      .toEqual({ token: TOKEN, hint: 'cancelled', newTab: false })
  })

  it('takes the first of repeated parameters', () => {
    expect(paymentReturnFromQuery({ payment: [TOKEN, OTHER_TOKEN], r: ['failed', 'success'] }))
      .toEqual({ token: TOKEN, hint: 'failed', newTab: false })
  })

  it('drops a way back it does not know, keeping the payment', () => {
    expect(paymentReturnFromQuery({ payment: TOKEN, r: 'paid', tab: 'yes' }))
      .toEqual({ token: TOKEN, hint: null, newTab: false })
  })

  it('is null without a well-formed token', () => {
    expect(paymentReturnFromQuery({})).toBeNull()
    expect(paymentReturnFromQuery({ payment: '../../etc' })).toBeNull()
    expect(paymentReturnFromQuery(undefined)).toBeNull()
  })
})

describe('returnState', () => {
  it('says paid only to a payer just back from paying', () => {
    expect(returnState({ status: 'paid' }, { hint: 'success' })).toBe(STATE.PAID)
    expect(returnState({ status: 'paid' })).toBe(STATE.ALREADY_PAID)
    expect(returnState({ status: 'paid' }, { hint: 'cancelled' })).toBe(STATE.ALREADY_PAID)
  })

  it('maps the settled statuses whatever the way back says', () => {
    for (const hint of [null, 'success', 'failed', 'cancelled']) {
      expect(returnState({ status: 'in_review' }, { hint })).toBe(STATE.IN_REVIEW)
      expect(returnState({ status: 'expired' }, { hint })).toBe(STATE.EXPIRED)
      expect(returnState({ status: 'cancelled' }, { hint })).toBe(STATE.WITHDRAWN)
    }
  })

  it('keeps asking after a success the server has not confirmed, and never offers to pay again', () => {
    expect(returnState(awaiting(), { hint: 'success' })).toBeNull()
    expect(returnState(awaiting(), { hint: 'success', exhausted: true })).toBe(STATE.PENDING)
    expect(returnState(awaiting({ can_pay: false }), { hint: 'success', exhausted: true })).toBe(STATE.PENDING)
  })

  it('offers the page again after a decline or a cancel', () => {
    expect(returnState(awaiting(), { hint: 'failed' })).toBe(STATE.DECLINED)
    expect(returnState(awaiting(), { hint: 'cancelled' })).toBe(STATE.CANCELLED)
    expect(returnState(awaiting())).toBe(STATE.READY)
  })

  it('says unavailable when the payment cannot be made now', () => {
    expect(returnState(awaiting({ can_pay: false }), { hint: 'failed' })).toBe(STATE.UNAVAILABLE)
    expect(returnState(awaiting({ can_pay: false }))).toBe(STATE.UNAVAILABLE)
    expect(returnState({ status: 'something_new' })).toBe(STATE.UNAVAILABLE)
    expect(returnState(null)).toBe(STATE.UNAVAILABLE)
  })
})

describe('isSettled and offersPayment', () => {
  it('never offers a payment in a settled state', () => {
    for (const state of Object.values(STATE)) {
      expect(isSettled(state) && offersPayment(state)).toBe(false)
    }
  })

  it('offers a payment only where the payer has not been charged', () => {
    expect([STATE.READY, STATE.DECLINED, STATE.CANCELLED, STATE.OPEN_FAILED].every(offersPayment)).toBe(true)
    expect([STATE.PENDING, STATE.VERIFYING, STATE.WAITING, STATE.CHECK_FAILED, STATE.EXHAUSTED].some(offersPayment)).toBe(false)
  })
})

describe('recentlyOpened', () => {
  const now = Date.parse('2026-10-20T12:00:00Z')

  it('is true for a page opened in the last hour that is still open', () => {
    expect(recentlyOpened({ last_attempt: { status: 'open', created_at: '2026-10-20T11:30:00Z' } }, now)).toBe(true)
  })

  it('is false for an old, a finished or a missing attempt', () => {
    expect(recentlyOpened({ last_attempt: { status: 'open', created_at: '2026-10-20T10:59:00Z' } }, now)).toBe(false)
    expect(recentlyOpened({ last_attempt: { status: 'failed', created_at: '2026-10-20T11:59:00Z' } }, now)).toBe(false)
    expect(recentlyOpened({ last_attempt: null }, now)).toBe(false)
    expect(recentlyOpened(null, now)).toBe(false)
  })
})

describe('checkoutFailure', () => {
  it('reads the server refusal codes', () => {
    expect(checkoutFailure(httpError(503, { code: 'payment_paused' }))).toEqual({ state: STATE.UNAVAILABLE })
    expect(checkoutFailure(httpError(422, { code: 'payment_unavailable' }))).toEqual({ state: STATE.UNAVAILABLE })
    expect(checkoutFailure(httpError(429, { code: 'payment_attempts_exhausted' }))).toEqual({ state: STATE.EXHAUSTED })
  })

  it('asks the server again when the payment is no longer payable', () => {
    expect(checkoutFailure(httpError(409, { code: 'payment_not_payable', status: 'paid' })))
      .toEqual({ state: STATE.VERIFYING, status: 'paid' })
  })

  it('says not found for a 404', () => {
    expect(checkoutFailure(httpError(404, { message: 'Not found' }))).toEqual({ state: STATE.NOT_FOUND })
  })

  it('tells a dropped connection from a refusal', () => {
    const dropped = Object.assign(new Error('fetch failed'), { name: 'FetchError' })

    expect(checkoutFailure(dropped)).toEqual({ state: STATE.OPEN_FAILED, offline: true })
    expect(checkoutFailure(httpError(502, { code: 'payment_provider_unavailable' })))
      .toEqual({ state: STATE.OPEN_FAILED, offline: false })
  })
})

describe('isSafeCheckoutUrl', () => {
  it('follows only https addresses', () => {
    expect(isSafeCheckoutUrl('https://secure.cardcom.solutions/External/LowProfile.aspx?LowProfileCode=abc')).toBe(true)
    for (const url of ['http://secure.cardcom.solutions/', 'javascript:alert(1)', 'data:text/html,hi', '/relative', '', null]) {
      expect(isSafeCheckoutUrl(url)).toBe(false)
    }
  })

  it('follows the pretend Cardcom on this machine only in the dev server', () => {
    const fake = 'http://127.0.0.1:39636/External/lowProfileClearing/1000.aspx'
    expect(isSafeCheckoutUrl(fake)).toBe(false)
    expect(isSafeCheckoutUrl(fake, { dev: true })).toBe(true)
    expect(isSafeCheckoutUrl('http://localhost:39636/x', { dev: true })).toBe(true)
    for (const url of ['http://secure.cardcom.solutions/', 'http://10.0.0.5/', 'javascript:alert(1)']) {
      expect(isSafeCheckoutUrl(url, { dev: true })).toBe(false)
    }
  })
})

describe('page addresses', () => {
  const location = { href: 'https://forms.example.test/forms/yoga?utm_source=mail&payment=old&r=failed&tab=1#top' }

  it('builds the payment address on the form page, dropping everything else', () => {
    expect(paymentPageUrl(location, TOKEN)).toBe(`https://forms.example.test/forms/yoga?payment=${TOKEN}`)
  })

  it('cleans the way back from the address, keeping the rest', () => {
    expect(addressWithoutPayment(location)).toBe('/forms/yoga?utm_source=mail#top')
    expect(addressWithoutPayment({ href: `https://forms.example.test/forms/yoga?payment=${TOKEN}&r=success` }))
      .toBe('/forms/yoga')
  })

  it('drops what Cardcom appends to its redirect, but only on the way back from it', () => {
    const back = `https://forms.example.test/forms/yoga?payment=${TOKEN}&r=success&terminalnumber=1000`
      + '&lowprofilecode=0b7f0c3e-7a4b-4b39-9d55-2f4f8f1d6a10&ResponeCode=0&Operation=1&ResponseCode=0&Status=0&utm_source=mail'
    expect(addressWithoutPayment({ href: back })).toBe('/forms/yoga?utm_source=mail')
    // A payment link the owner copied is not a return from Cardcom.
    expect(addressWithoutPayment({ href: `https://forms.example.test/forms/yoga?payment=${TOKEN}&status=vip` }))
      .toBe('/forms/yoga?status=vip')
  })
})

describe('the payment kept on this device', () => {
  it('remembers a payment and gives it back', () => {
    const storage = memoryStorage()
    rememberPayment(storage, 'yoga', { token: TOKEN, amountMinor: 18000, expiresAt: '2026-10-27T12:00:00Z' })

    expect(storage.values.has(paymentResumeKey('yoga'))).toBe(true)
    expect(rememberedPayment(storage, 'yoga', Date.parse('2026-10-21T12:00:00Z')))
      .toEqual({ token: TOKEN, amountMinor: 18000, expiresAt: '2026-10-27T12:00:00Z' })
  })

  it('keeps nothing for a malformed token, and normalises odd fields', () => {
    const storage = memoryStorage()
    rememberPayment(storage, 'yoga', { token: 'bad' })
    expect(storage.values.size).toBe(0)

    rememberPayment(storage, 'yoga', { token: TOKEN, amountMinor: 12.5, expiresAt: 7 as unknown as string })
    expect(rememberedPayment(storage, 'yoga')).toEqual({ token: TOKEN, amountMinor: null, expiresAt: null })
  })

  it('drops an expired or unreadable record', () => {
    const storage = memoryStorage()
    rememberPayment(storage, 'yoga', { token: TOKEN, expiresAt: '2026-10-20T12:00:00Z' })
    expect(rememberedPayment(storage, 'yoga', Date.parse('2026-10-20T12:00:01Z'))).toBeNull()
    expect(storage.values.size).toBe(0)

    storage.setItem(paymentResumeKey('yoga'), '{not json')
    expect(rememberedPayment(storage, 'yoga')).toBeNull()
    expect(storage.values.size).toBe(0)
  })

  it('forgets only the payment it is asked to', () => {
    const storage = memoryStorage()
    rememberPayment(storage, 'yoga', { token: TOKEN })

    forgetPayment(storage, 'yoga', OTHER_TOKEN)
    expect(rememberedPayment(storage, 'yoga')?.token).toBe(TOKEN)

    forgetPayment(storage, 'yoga', TOKEN)
    expect(rememberedPayment(storage, 'yoga')).toBeNull()
  })

  it('keeps forms apart', () => {
    const storage = memoryStorage()
    rememberPayment(storage, 'yoga', { token: TOKEN })

    expect(rememberedPayment(storage, 'pilates')).toBeNull()
  })

  it('never throws when storage is blocked or missing', () => {
    expect(() => rememberPayment(blockedStorage(), 'yoga', { token: TOKEN })).not.toThrow()
    expect(rememberedPayment(blockedStorage(), 'yoga')).toBeNull()
    expect(() => forgetPayment(blockedStorage(), 'yoga', TOKEN)).not.toThrow()
    expect(rememberedPayment(undefined, 'yoga')).toBeNull()
  })
})

describe('the payment this tab came back to', () => {
  it('keeps the return for a reload of the cleaned address', () => {
    const storage = memoryStorage()
    keepPaymentReturn(storage, 'yoga', { token: TOKEN, hint: 'success', newTab: true })

    expect(storage.values.has(paymentReturnKey('yoga'))).toBe(true)
    expect(keptPaymentReturn(storage, 'yoga')).toEqual({ token: TOKEN, hint: 'success', newTab: true })

    dropPaymentReturn(storage, 'yoga')
    expect(keptPaymentReturn(storage, 'yoga')).toBeNull()
  })

  it('normalises what it reads back', () => {
    const storage = memoryStorage()
    storage.setItem(paymentReturnKey('yoga'), JSON.stringify({ token: TOKEN, hint: 'paid', newTab: 'yes' }))

    expect(keptPaymentReturn(storage, 'yoga')).toEqual({ token: TOKEN, hint: null, newTab: false })
  })

  it('keeps nothing that is not a payment', () => {
    const storage = memoryStorage()
    keepPaymentReturn(storage, 'yoga', { token: 'nope' })
    storage.setItem(paymentReturnKey('pilates'), '[')

    expect(keptPaymentReturn(storage, 'yoga')).toBeNull()
    expect(keptPaymentReturn(storage, 'pilates')).toBeNull()
  })

  it('never throws when storage is blocked', () => {
    expect(() => keepPaymentReturn(blockedStorage(), 'yoga', { token: TOKEN })).not.toThrow()
    expect(keptPaymentReturn(blockedStorage(), 'yoga')).toBeNull()
    expect(() => dropPaymentReturn(blockedStorage(), 'yoga')).not.toThrow()
  })
})

describe('paidReceipt', () => {
  it('shows each fact Cardcom reported', () => {
    expect(paidReceipt({
      paid: {
        installments: 3,
        card_last4: '4580',
        transaction_id: 123456,
        document_number: ' 7001 ',
        document_url: 'https://secure.cardcom.solutions/Interface/GetDocument.aspx?id=1',
      },
    })).toEqual({
      installments: 3,
      cardLast4: '4580',
      transactionId: '123456',
      documentNumber: '7001',
      documentUrl: 'https://secure.cardcom.solutions/Interface/GetDocument.aspx?id=1',
    })
  })

  it('leaves out what is missing, single, malformed or unsafe', () => {
    expect(paidReceipt({
      paid: { installments: 1, card_last4: '45x0', transaction_id: '', document_url: 'javascript:alert(1)' },
    })).toEqual({
      installments: null,
      cardLast4: null,
      transactionId: null,
      documentNumber: null,
      documentUrl: null,
    })
    expect(paidReceipt(null).installments).toBeNull()
  })
})

describe('settlePayment', () => {
  const decideFor = (hint: string | null) => (view: Record<string, unknown>, { exhausted }: { exhausted: boolean }) =>
    returnState(view, { hint, exhausted })
  const noWait = vi.fn(() => Promise.resolve())

  it('settles as soon as the server confirms', async () => {
    const check = vi.fn()
      .mockResolvedValueOnce(awaiting())
      .mockResolvedValueOnce({ status: 'paid' })
    const onView = vi.fn()

    const result = await settlePayment({ check, decide: decideFor('success'), delays: [10, 20, 30], wait: noWait, onView })

    expect(result).toEqual({ state: STATE.PAID, view: { status: 'paid' } })
    expect(check).toHaveBeenCalledTimes(2)
    expect(onView).toHaveBeenCalledTimes(2)
  })

  it('waits on the schedule between checks', async () => {
    vi.useFakeTimers()
    try {
      const check = vi.fn()
        .mockResolvedValueOnce(awaiting())
        .mockResolvedValueOnce(awaiting())
        .mockResolvedValueOnce({ status: 'paid' })

      const settled = settlePayment({ check, decide: decideFor('success'), delays: [1000, 2000] })

      await vi.advanceTimersByTimeAsync(999)
      expect(check).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(check).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(2000)

      await expect(settled).resolves.toEqual({ state: STATE.PAID, view: { status: 'paid' } })
      expect(check).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ends pending, not payable, when the schedule runs out unconfirmed', async () => {
    const check = vi.fn().mockResolvedValue(awaiting())

    const result = await settlePayment({ check, decide: decideFor('success'), delays: [1, 1], wait: noWait })

    expect(result).toEqual({ state: STATE.PENDING, view: awaiting() })
    expect(check).toHaveBeenCalledTimes(3)
  })

  it('keeps going through a dropped connection', async () => {
    const check = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('offline'), { name: 'FetchError' }))
      .mockResolvedValueOnce({ status: 'paid' })

    const result = await settlePayment({ check, decide: decideFor('success'), delays: [1], wait: noWait })

    expect(result?.state).toBe(STATE.PAID)
  })

  it('says the check failed when the server never answered', async () => {
    const check = vi.fn().mockRejectedValue(Object.assign(new Error('offline'), { name: 'FetchError' }))

    const result = await settlePayment({ check, decide: decideFor('success'), delays: [1, 1], wait: noWait })

    expect(result).toEqual({ state: STATE.CHECK_FAILED, view: null })
    expect(check).toHaveBeenCalledTimes(3)
  })

  it('stops at once for a payment that does not exist', async () => {
    const check = vi.fn().mockRejectedValue(httpError(404))

    const result = await settlePayment({ check, decide: decideFor('success'), delays: [1, 1], wait: noWait })

    expect(result).toEqual({ state: STATE.NOT_FOUND, view: null })
    expect(check).toHaveBeenCalledTimes(1)
  })

  it('returns null once cancelled, without asking again', async () => {
    let cancelled = false
    const check = vi.fn(() => {
      cancelled = true
      return Promise.resolve(awaiting())
    })
    const onView = vi.fn()

    const result = await settlePayment({ check, decide: decideFor('success'), delays: [1], wait: noWait, cancelled: () => cancelled, onView })

    expect(result).toBeNull()
    expect(check).toHaveBeenCalledTimes(1)
    expect(onView).not.toHaveBeenCalled()
  })
})

describe('the submit button', () => {
  const payment = (settings: Record<string, unknown>) => ({ id: 'pay', type: 'payment', provider: 'cardcom', ...settings })
  const formWith = (settings: Record<string, unknown>) => ({
    properties: [
      { id: 'plan', type: 'select', select: { options: [{ id: 'a', name: 'בסיסי' }] } },
      payment(settings),
    ],
  })

  it('owes the fixed amount', () => {
    expect(owedPaymentMinor(formWith({ amount_source: 'fixed', amount: '180' }), {})).toBe(18000)
    expect(sendingLeadsToPayment(formWith({ amount_source: 'fixed', amount: '180' }), {})).toBe(true)
  })

  it('owes nothing without a Cardcom block, or for a hidden one', () => {
    expect(owedPaymentMinor({ properties: [] }, {})).toBeNull()
    expect(owedPaymentMinor({ properties: [{ id: 'stripe', type: 'payment', amount: 10 }] }, {})).toBeNull()
    expect(owedPaymentMinor(formWith({ amount_source: 'fixed', amount: '180', hidden: true }), {})).toBeNull()
    expect(owedPaymentMinor(undefined, {})).toBeNull()
  })

  it('owes nothing for an amount outside the limits Cardcom takes', () => {
    expect(owedPaymentMinor(formWith({ amount_source: 'fixed', amount: '0.5' }), {})).toBeNull()
    expect(owedPaymentMinor(formWith({ amount_source: 'fixed', amount: '50001' }), {})).toBeNull()
  })

  it('names the payment on the button only when one is owed', () => {
    const t = (key: string) => `t:${key}`
    const manager = (settings: Record<string, unknown>) => ({
      config: { value: formWith(settings) },
      form: { data: () => ({}) },
    })

    expect(usePaymentSubmitLabel(manager({ amount_source: 'fixed', amount: '180' }), t).value)
      .toBe('t:forms.payment.cardcom.submit_and_pay')
    expect(usePaymentSubmitLabel(manager({ amount_source: 'fixed', amount: '0' }), t).value).toBeNull()
    expect(usePaymentSubmitLabel(null, t).value).toBeNull()
  })
})
