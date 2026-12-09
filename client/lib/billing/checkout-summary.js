/**
 * The order summary beside the Paddle payment form.
 *
 * Paddle's inline checkout frame shows only the payment fields: no line items,
 * no totals and no renewal terms. Paddle's rules for inline checkout leave all
 * of that to the page around the frame, and a buyer who cannot see what they
 * are about to pay, beside a form they read in a foreign language, is a buyer
 * who closes the tab.
 *
 * Paddle.js reports the live numbers on its checkout events (`checkout.loaded`,
 * `checkout.updated`, discount and customer events), already in the
 * customer's currency and after tax and any discount. Until the first one
 * arrives, the summary is estimated from the plan matrix: the same list price
 * the pricing page quoted.
 *
 * Pure functions only (no Vue, no network), so the numbers a customer reads
 * before paying are unit-testable on their own.
 */
import { addDays, addMonths, addWeeks, addYears } from 'date-fns'

const INTERVALS = ['day', 'week', 'month', 'year']

const CURRENCY_SYMBOLS = {
  ILS: '\u20aa',
  USD: '$',
  EUR: '\u20ac',
  GBP: '\u00a3',
}

const CYCLE_PHRASES = {
  day: { one: 'בכל יום', many: (count) => `בכל ${count} ימים` },
  week: { one: 'בכל שבוע', many: (count) => `בכל ${count} שבועות` },
  month: { one: 'בכל חודש', many: (count) => `בכל ${count} חודשים` },
  year: { one: 'בכל שנה', many: (count) => `בכל ${count} שנים` },
}

const ADD_INTERVAL = { day: addDays, week: addWeeks, month: addMonths, year: addYears }

// Paddle.js amounts are major-unit numbers (35, 29.66), not API minor units.
const amount = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)

const period = (value) => {
  const frequency = Number(value?.frequency)
  if (!INTERVALS.includes(value?.interval) || !Number.isInteger(frequency) || frequency < 1) return null

  return { interval: value.interval, frequency }
}

/**
 * `₪35`, `₪29.66`, `₪1,788`: the format the pricing page quotes in. Whole
 * amounts drop the decimals, so the plan price reads the same on both pages.
 */
export function formatCheckoutAmount(value, currency = 'ILS') {
  const number = Number(value)
  if (!Number.isFinite(number)) return ''

  const digits = Math.abs(number - Math.round(number)) < 0.005 ? 0 : 2
  const formatted = Math.abs(number).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  const symbol = CURRENCY_SYMBOLS[currency]
  const sign = number < 0 ? '\u2212' : ''

  return symbol ? `${sign}${symbol}${formatted}` : `${sign}${formatted} ${currency}`
}

/**
 * The live totals carried by a Paddle.js checkout event, or null when it
 * carries none. `checkout.error` and `checkout.warning` have a different
 * payload, and `checkout.closed` may have no data at all.
 */
export function checkoutTotalsFromEvent(event) {
  const data = event?.data
  const currency = typeof data?.currency_code === 'string' && /^[A-Z]{3}$/.test(data.currency_code)
    ? data.currency_code
    : null
  const total = amount(data?.totals?.total)
  if (!currency || total === null) return null

  const items = Array.isArray(data.items) ? data.items : []
  const recurring = items.find((item) => item?.billing_cycle) || null

  return {
    currency,
    subtotal: amount(data.totals.subtotal),
    discount: amount(data.totals.discount) ?? 0,
    tax: amount(data.totals.tax),
    total,
    recurringTotal: amount(data.recurring_totals?.total) ?? amount(recurring?.recurring_totals?.total),
    cycle: period(recurring?.billing_cycle),
    trial: period(recurring?.trial_period),
  }
}

/**
 * What the pricing page quoted for this plan, as checkout totals, for the
 * moment between opening the page and Paddle's first event. `tier` is a
 * normalized tier from `usePlanMatrix()`: `monthly` is the monthly price and
 * `yearly` the per-month price of the annual plan.
 *
 * `discountPercent` is the discount on the transaction. Paddle takes it off
 * every charge, the first included, so the estimate does too; quoting the list
 * price for the second before Paddle's own totals arrive would read as the
 * discount having gone missing. `discountPayments` limits it to the first
 * charges (a partner's member discount); null means it lasts (the nonprofit /
 * student one). The next charge after a one-payment discount is the list price.
 */
export function planCheckoutTotals(tier, { yearly = false, trialDays = null, currency = 'ILS', discountPercent = null, discountPayments = null } = {}) {
  const listTotal = yearly ? Number(tier?.yearly) * 12 : Number(tier?.monthly)
  if (!Number.isFinite(listTotal) || listTotal <= 0) return null

  const percent = Number(discountPercent)
  const discounted = Number.isFinite(percent) && percent > 0 && percent < 100
  const discountedTotal = discounted ? Math.round(listTotal * (100 - percent)) / 100 : listTotal

  const days = Number(trialDays)
  const trial = Number.isInteger(days) && days > 0 ? { interval: 'day', frequency: days } : null

  // The charge the renewal line names: the first one after a trial, else the
  // second. Both are discounted unless the discount covers one payment only
  // and that payment is today's.
  const payments = Number(discountPayments)
  const limited = Number.isInteger(payments) && payments >= 1
  const recurringTotal = limited && payments === 1 && !trial ? listTotal : discountedTotal

  return {
    currency,
    subtotal: null,
    discount: 0,
    tax: null,
    total: trial ? 0 : discountedTotal,
    recurringTotal,
    cycle: { interval: yearly ? 'year' : 'month', frequency: 1 },
    trial,
  }
}

/** The date the first renewal is charged: after the trial, or one billing cycle from now. */
export function nextChargeDate({ cycle, trial } = {}, from = new Date()) {
  const step = trial || cycle
  if (!step) return null

  return ADD_INTERVAL[step.interval](from, step.frequency)
}

function cyclePhrase(cycle) {
  const phrases = CYCLE_PHRASES[cycle?.interval]
  if (!phrases) return null

  return cycle.frequency === 1 ? phrases.one : phrases.many(cycle.frequency)
}

const near = (left, right) => Math.abs(left - right) < 0.011

/**
 * The breakdown Paddle requires beside an inline checkout: subtotal, tax and
 * total, with the currency. It is shown only when Paddle's numbers add up, and
 * not for a free trial's zero subtotal, where it would only list zeroes.
 */
function breakdownRows({ subtotal, discount, tax, total, currency }) {
  if (subtotal === null || subtotal <= 0 || tax === null) return []

  const rows = [{ key: 'subtotal', label: 'סכום ביניים', value: formatCheckoutAmount(subtotal, currency) }]
  if (discount > 0) {
    rows.push({ key: 'discount', label: 'הנחה', value: formatCheckoutAmount(-discount, currency) })
  }

  if (near(subtotal - discount + tax, total)) {
    rows.push({ key: 'tax', label: 'מע״מ ומסים', value: formatCheckoutAmount(tax, currency) })
    return rows
  }
  if (near(subtotal - discount, total)) {
    rows.push({ key: 'tax', label: 'מתוכם מע״מ ומסים', value: formatCheckoutAmount(tax, currency) })
    return rows
  }

  return []
}

/**
 * Everything the summary renders, as display strings.
 *
 * Paddle's numbers win whenever there are any. The estimate fills only what an
 * event left out, and never across currencies: a price Paddle localized to
 * dollars is not followed by a renewal quoted in shekels.
 *
 * @param {object} options
 * @param {object|null} options.live totals from `checkoutTotalsFromEvent`
 * @param {object|null} options.estimate totals from `planCheckoutTotals`
 * @param {Date} [options.now]
 * @returns {{ live: boolean, rows: Array<{ key: string, label: string, value: string }>, dueToday: string, renewal: string|null }|null}
 */
export function checkoutSummary({ live = null, estimate = null, now = new Date() } = {}) {
  const source = live || estimate
  if (!source) return null

  const fallback = live && estimate && estimate.currency === live.currency ? estimate : null
  const terms = {
    recurringTotal: source.recurringTotal ?? fallback?.recurringTotal ?? null,
    cycle: source.cycle || fallback?.cycle || null,
    // Whether the first charge waits for a trial is Paddle's call once it has
    // spoken: it is the one that will charge the card.
    trial: source.trial,
  }

  let renewal = null
  const phrase = cyclePhrase(terms.cycle)
  const date = nextChargeDate(terms, now)
  if (terms.recurringTotal !== null && phrase && date) {
    // Non-breaking, so a narrow column wraps before the date rather than
    // leaving its year alone on the next line.
    const day = date.toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' })
      .replace(/ /g, '\u00a0')
    renewal = `ואחר כך ${formatCheckoutAmount(terms.recurringTotal, source.currency)} ${phrase}, החל מ-${day}.`
  }

  return {
    live: Boolean(live),
    rows: live ? breakdownRows(live) : [],
    dueToday: formatCheckoutAmount(source.total, source.currency),
    renewal,
  }
}
