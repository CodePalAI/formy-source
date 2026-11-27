/**
 * The payer's side of a payment: what to show after the form is sent, on the
 * way back from Cardcom's page, and when someone opens their resume link.
 *
 * The server is the only judge of whether a payment happened. Everything here
 * reads its answer (`RespondentPaymentView`) and decides which words to show
 * and what the payer can do next; nothing here marks anything paid. The
 * `r=success` Cardcom puts on the way back is a hint about where to look, not
 * a fact: a payer who arrives with it still waits for the server to say so.
 */
import { isConnectionFailure } from '~/lib/server-message.js'

/** The resume link's token, as the API's routes accept it. */
export const PAYMENT_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/

export const HINT_SUCCESS = 'success'
export const HINT_FAILED = 'failed'
export const HINT_CANCELLED = 'cancelled'
const HINTS = new Set([HINT_SUCCESS, HINT_FAILED, HINT_CANCELLED])

/** The server's statuses, as the payer view names them. */
export const STATUS_AWAITING = 'awaiting_payment'
export const STATUS_PAID = 'paid'
export const STATUS_IN_REVIEW = 'in_review'
export const STATUS_EXPIRED = 'expired'
export const STATUS_CANCELLED = 'cancelled'

/** What the payer is shown. */
export const STATE = Object.freeze({
  // Before anything is known, and while the server is asked again.
  VERIFYING: 'verifying',
  // Just sent: on the way to the payment page.
  OPENING: 'opening',
  // In a frame: the page is ready behind a link that opens a tab.
  LINK: 'link',
  // In a frame, after the link was followed: paying in the other tab.
  WAITING: 'waiting',
  // Back from Cardcom, and the server confirmed it.
  PAID: 'paid',
  // A resume link for a payment already made.
  ALREADY_PAID: 'already_paid',
  // Cardcom's page declined the card and sent the payer back.
  DECLINED: 'declined',
  // The payer left Cardcom's page without paying.
  CANCELLED: 'cancelled',
  // A resume link for a payment that can still be made.
  READY: 'ready',
  // Back with a success hint the server cannot confirm yet.
  PENDING: 'pending',
  // The server could not be reached to ask.
  CHECK_FAILED: 'check_failed',
  EXPIRED: 'expired',
  // The business cancelled the request.
  WITHDRAWN: 'withdrawn',
  // Paid, with something the business has to look at.
  IN_REVIEW: 'in_review',
  // Payments are paused, or this form cannot take them now.
  UNAVAILABLE: 'unavailable',
  // The page could not be opened; the payer can try again.
  OPEN_FAILED: 'open_failed',
  // Too many pages opened for one payment.
  EXHAUSTED: 'exhausted',
  NOT_FOUND: 'not_found',
})

/** States that end the visit: nothing more will change on its own. */
const SETTLED = new Set([
  STATE.PAID, STATE.ALREADY_PAID, STATE.EXPIRED, STATE.WITHDRAWN, STATE.IN_REVIEW, STATE.NOT_FOUND,
])

export function isSettled(state) {
  return SETTLED.has(state)
}

/** States in which the payer can open the payment page. */
const PAYABLE = new Set([STATE.READY, STATE.DECLINED, STATE.CANCELLED, STATE.OPEN_FAILED])

export function offersPayment(state) {
  return PAYABLE.has(state)
}

/**
 * The server's answer after a return with `r=success` is checked again on
 * this schedule, about a minute in all, before the payer is told it is
 * taking longer than usual. Cardcom calls our webhook within seconds; this
 * covers the slow cases without hammering the API (it allows 20 a minute).
 */
export const VERIFY_DELAYS_MS = Object.freeze([1000, 2000, 3000, 5000, 8000, 13000, 13000, 13000])

/** How often a framed form looks for a payment made in another tab. */
export const WAITING_POLL_MS = 5000
/** And for how long, after which the payer checks by hand. */
export const WAITING_POLL_LIMIT_MS = 30 * 60 * 1000

function first(value) {
  const one = Array.isArray(value) ? value[0] : value
  return typeof one === 'string' ? one : null
}

export function isPaymentToken(value) {
  return typeof value === 'string' && PAYMENT_TOKEN_PATTERN.test(value)
}

/**
 * The payment a page address points at: `?payment={token}`, with the way
 * back from Cardcom's page (`r=`) and whether that page was opened in a tab
 * of its own (`tab=1`, from a framed form).
 *
 * @param {Record<string, unknown>} query - the route's query
 * @returns {{token: string, hint: string|null, newTab: boolean}|null}
 */
export function paymentReturnFromQuery(query) {
  const token = first(query?.payment)
  if (!isPaymentToken(token)) return null

  const hint = first(query?.r)
  return {
    token,
    hint: HINTS.has(hint) ? hint : null,
    newTab: first(query?.tab) === '1',
  }
}

/**
 * What to show for the server's answer, or null while it is worth asking
 * again (back from a success, and the server has not heard of it yet).
 *
 * @param {Object|null} view - the server's payer view
 * @param {{hint?: string|null, exhausted?: boolean}} [options] -
 *   `exhausted` once no checks are left on the schedule
 * @returns {string|null}
 */
export function returnState(view, { hint = null, exhausted = false } = {}) {
  switch (view?.status) {
    case STATUS_PAID:
      return hint === HINT_SUCCESS ? STATE.PAID : STATE.ALREADY_PAID
    case STATUS_IN_REVIEW:
      return STATE.IN_REVIEW
    case STATUS_EXPIRED:
      return STATE.EXPIRED
    case STATUS_CANCELLED:
      return STATE.WITHDRAWN
    case STATUS_AWAITING:
      break
    default:
      return STATE.UNAVAILABLE
  }

  // Cardcom said it went through and the server has not confirmed it yet.
  // Never offer to pay again here: that is how a payer is charged twice.
  if (hint === HINT_SUCCESS) return exhausted ? STATE.PENDING : null

  if (!view.can_pay) return STATE.UNAVAILABLE
  if (hint === HINT_CANCELLED) return STATE.CANCELLED
  if (hint === HINT_FAILED) return STATE.DECLINED

  return STATE.READY
}

/**
 * Whether a page was opened for this payment in the last hour and might
 * still be paid in: a payer who comes back by their link may have paid
 * already, and is offered a check before a second page.
 */
export function recentlyOpened(view, now = Date.now()) {
  const at = Date.parse(view?.last_attempt?.created_at ?? '')
  if (!Number.isFinite(at)) return false
  return view.last_attempt.status === 'open' && now - at < 60 * 60 * 1000
}

function errorCode(error) {
  return error?.data?.code ?? error?.response?._data?.code ?? null
}

function errorStatus(error) {
  return error?.response?.status ?? error?.status ?? error?.statusCode ?? null
}

/** Did the server say there is no such payment (or no such form)? */
export function isMissingPayment(error) {
  return errorStatus(error) === 404
}

/**
 * Why the payment page could not be opened, as the payer is told it.
 *
 * @returns {{state: string, offline?: boolean, status?: string}}
 */
export function checkoutFailure(error) {
  if (isMissingPayment(error)) return { state: STATE.NOT_FOUND }

  switch (errorCode(error)) {
    case 'payment_paused':
    case 'payment_unavailable':
      return { state: STATE.UNAVAILABLE }
    case 'payment_attempts_exhausted':
      return { state: STATE.EXHAUSTED }
    case 'payment_not_payable':
      // Paid, cancelled or expired meanwhile: the server's view says which.
      return { state: STATE.VERIFYING, status: error?.data?.status ?? null }
  }

  return { state: STATE.OPEN_FAILED, offline: isConnectionFailure(error) }
}

// The pretend Cardcom (scripts/cardcom-fake.mjs) answers on plain http on this
// machine. `import.meta.dev` is false in a production build, which drops it.
const DEV_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

/**
 * Only Cardcom's own https page is followed. The server builds the address
 * and checks its host; this is the last look before the browser leaves.
 */
export function isSafeCheckoutUrl(url, { dev = Boolean(import.meta.dev) } = {}) {
  if (typeof url !== 'string' || url === '') return false
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:') return true
    return dev && parsed.protocol === 'http:' && DEV_LOOPBACK_HOSTS.has(parsed.hostname)
  } catch {
    return false
  }
}

/**
 * The address of this payment on the form's own page, which the payer can
 * come back to: what the address bar shows while they pay.
 */
export function paymentPageUrl(location, token) {
  const url = new URL(location.href)
  url.search = ''
  url.hash = ''
  url.searchParams.set('payment', token)
  return url.toString()
}

const RETURN_PARAMS = ['payment', 'r', 'tab']
// What Cardcom appends to its redirects (spike, 20.10.2026; sic ResponeCode).
// Formy never reads them: the result is verified with Cardcom server to server.
const CARDCOM_REDIRECT_PARAMS = new Set(['terminalnumber', 'lowprofilecode', 'responecode', 'responsecode', 'operation', 'status'])

/**
 * The page's address without the payment it came back to: what the address
 * bar shows once the page has read it. Cardcom's own additions go too;
 * anything else in it stays.
 */
export function addressWithoutPayment(location) {
  const url = new URL(location.href)
  const cameBackFromCardcom = url.searchParams.has('r')
  RETURN_PARAMS.forEach((name) => url.searchParams.delete(name))
  if (cameBackFromCardcom) {
    ;[...url.searchParams.keys()]
      .filter((name) => CARDCOM_REDIRECT_PARAMS.has(name.toLowerCase()))
      .forEach((name) => url.searchParams.delete(name))
  }
  return `${url.pathname}${url.search}${url.hash}`
}

/**
 * Leave this page for another address: Cardcom's page, or the form's own
 * redirect once paid. One place, so a test can stand in for the browser.
 */
export function leavePageFor(url) {
  window.location.assign(url)
}

const RESUME_KEY_PREFIX = 'formy:payment-resume:'

export function paymentResumeKey(slug) {
  return `${RESUME_KEY_PREFIX}${slug}`
}

/**
 * Keep the way back to an unpaid payment on this device, so a payer who
 * closes the tab before paying is offered it next time they open the form.
 * Best effort: storage that is blocked or full keeps nothing.
 *
 * @param {Storage|undefined} storage
 * @param {string} slug
 * @param {{token: string, amountMinor?: number, expiresAt?: string|null}} payment
 */
export function rememberPayment(storage, slug, { token, amountMinor = null, expiresAt = null }) {
  if (!storage || !slug || !isPaymentToken(token)) return
  try {
    storage.setItem(paymentResumeKey(slug), JSON.stringify({
      token,
      amountMinor: Number.isInteger(amountMinor) ? amountMinor : null,
      expiresAt: typeof expiresAt === 'string' ? expiresAt : null,
    }))
  } catch {
    // Nothing kept: the payment's address is still in the address bar, and
    // the owner can copy its link for the payer.
  }
}

/**
 * The unpaid payment kept for this form on this device, if it has not run
 * out. A record that cannot be read, or has expired, is dropped.
 *
 * @returns {{token: string, amountMinor: number|null, expiresAt: string|null}|null}
 */
export function rememberedPayment(storage, slug, now = Date.now()) {
  if (!storage || !slug) return null

  let record = null
  try {
    record = JSON.parse(storage.getItem(paymentResumeKey(slug)) ?? 'null')
  } catch {
    record = null
  }

  if (!record || !isPaymentToken(record.token)) {
    forgetPayment(storage, slug)
    return null
  }

  const expiresAt = Date.parse(record.expiresAt ?? '')
  if (Number.isFinite(expiresAt) && expiresAt <= now) {
    forgetPayment(storage, slug)
    return null
  }

  return {
    token: record.token,
    amountMinor: Number.isInteger(record.amountMinor) ? record.amountMinor : null,
    expiresAt: typeof record.expiresAt === 'string' ? record.expiresAt : null,
  }
}

/** Drop the kept payment; only the given one when a token is passed. */
export function forgetPayment(storage, slug, token = null) {
  if (!storage || !slug) return
  try {
    if (token !== null) {
      const record = JSON.parse(storage.getItem(paymentResumeKey(slug)) ?? 'null')
      if (record?.token !== token) return
    }
    storage.removeItem(paymentResumeKey(slug))
  } catch {
    // Blocked storage keeps nothing to forget.
  }
}

const RETURN_KEY_PREFIX = 'formy:payment-return:'

export function paymentReturnKey(slug) {
  return `${RETURN_KEY_PREFIX}${slug}`
}

/**
 * Keep the payment this tab came back to. Its address is cleaned once the
 * page has read it, so the owner's analytics never see the token, and this
 * is how a reload in the same tab finds the payment again instead of an
 * empty form inviting a second response (and a second charge).
 *
 * @param {Storage|undefined} storage - the tab's session storage
 * @param {string} slug
 * @param {{token: string, hint?: string|null, newTab?: boolean}} paymentReturn
 */
export function keepPaymentReturn(storage, slug, paymentReturn) {
  if (!storage || !slug || !isPaymentToken(paymentReturn?.token)) return
  try {
    storage.setItem(paymentReturnKey(slug), JSON.stringify({
      token: paymentReturn.token,
      hint: HINTS.has(paymentReturn.hint) ? paymentReturn.hint : null,
      newTab: paymentReturn.newTab === true,
    }))
  } catch {
    // Nothing kept: a reload shows the form, and the payment is still offered.
  }
}

/** The payment this tab came back to, if it was kept. */
export function keptPaymentReturn(storage, slug) {
  if (!storage || !slug) return null
  try {
    const record = JSON.parse(storage.getItem(paymentReturnKey(slug)) ?? 'null')
    if (!record || !isPaymentToken(record.token)) return null
    return {
      token: record.token,
      hint: HINTS.has(record.hint) ? record.hint : null,
      newTab: record.newTab === true,
    }
  } catch {
    return null
  }
}

/** The payer moved on from this payment in this tab. */
export function dropPaymentReturn(storage, slug) {
  if (!storage || !slug) return
  try {
    storage.removeItem(paymentReturnKey(slug))
  } catch {
    // Blocked storage keeps nothing to drop.
  }
}

/**
 * The receipt lines the payer sees once paid, from the server's `paid`
 * facts. Each is shown only when Cardcom reported it.
 *
 * @returns {{installments: number|null, cardLast4: string|null, transactionId: string|null, documentNumber: string|null, documentUrl: string|null}}
 */
export function paidReceipt(view) {
  const paid = view?.paid ?? {}
  const installments = Number(paid.installments)
  const text = (value) => (typeof value === 'string' || typeof value === 'number') && String(value).trim() !== ''
    ? String(value).trim()
    : null
  const last4 = text(paid.card_last4)

  return {
    installments: Number.isInteger(installments) && installments > 1 ? installments : null,
    cardLast4: last4 !== null && /^\d{4}$/.test(last4) ? last4 : null,
    transactionId: text(paid.transaction_id),
    documentNumber: text(paid.document_number),
    documentUrl: isSafeCheckoutUrl(paid.document_url) ? paid.document_url : null,
  }
}

/**
 * Ask the server until it settles the payment or the schedule runs out.
 *
 * `check` asks once (the API's verify, which asks Cardcom). `decide` maps an
 * answer to a state, or null to keep asking; it is told when the schedule is
 * spent. A connection that drops keeps the loop going: a payer whose phone
 * lost signal on the way back has paid all the same.
 *
 * @param {{
 *   check: () => Promise<Object>,
 *   decide: (view: Object, options: {exhausted: boolean}) => string|null,
 *   delays?: readonly number[],
 *   wait?: (ms: number) => Promise<void>,
 *   cancelled?: () => boolean,
 *   onView?: (view: Object) => void,
 * }} options
 * @returns {Promise<{state: string, view: Object|null}|null>} null once cancelled
 */
export async function settlePayment({
  check,
  decide,
  delays = VERIFY_DELAYS_MS,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  cancelled = () => false,
  onView = () => {},
}) {
  let lastView = null

  for (let attempt = 0; ; attempt++) {
    const exhausted = attempt >= delays.length
    try {
      const view = await check()
      if (cancelled()) return null
      lastView = view
      onView(view)
      const state = decide(view, { exhausted })
      if (state) return { state, view }
    } catch (error) {
      if (cancelled()) return null
      if (isMissingPayment(error)) return { state: STATE.NOT_FOUND, view: null }
    }

    if (exhausted) return { state: lastView ? STATE.PENDING : STATE.CHECK_FAILED, view: lastView }

    await wait(delays[attempt])
    if (cancelled()) return null
  }
}
