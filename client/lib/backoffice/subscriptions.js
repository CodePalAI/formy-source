/**
 * Presentation helpers for the subscriptions tab.
 *
 * This is the revenue screen, so the two things most expensive to get subtly
 * wrong — what state a subscription is *actually* in, and how much money it is
 * — live here as plain functions instead of inside the component, where they
 * could only be checked by looking at them.
 *
 * Every amount that crosses this boundary is an integer in **minor units**
 * (agorot), exactly as the API sends it. Rendering minor units as whole shekels
 * is a 100x error on a screen an operator quotes to a customer, so there is one
 * convention and the conversion happens in exactly one place.
 */

import { translateEnum } from './labels.js'
import { parseTimestamp } from '../timestamps.js'

/** The console reads timestamps in Israel local time, like the rest of the app. */
export const SUBSCRIPTION_TIME_ZONE = 'Asia/Jerusalem'

/**
 * Derived lifecycle states, ordered by how much attention they want. The API
 * derives these from status *and* dates; the client never re-derives them, it
 * only renders them — one definition, so the badge and the filter agree.
 */
export const SUBSCRIPTION_STATES = [
  'past_due',
  'trial_expired',
  'trialing',
  'canceling',
  'pause_scheduled',
  'paused',
  'active',
  'ended',
]

/**
 * Badge colour per state.
 *
 * Deliberately calm: only a failing payment is an error, because only a failing
 * payment is losing money right now. A finished subscription is not a fault —
 * colouring every cancellation red trains operators to ignore red.
 */
const STATE_COLORS = {
  past_due: 'error',
  trial_expired: 'warning',
  canceling: 'warning',
  trialing: 'info',
  active: 'success',
  paused: 'neutral',
  pause_scheduled: 'neutral',
  ended: 'neutral',
}

export function subscriptionStateColor(state) {
  return STATE_COLORS[state] || 'neutral'
}

/**
 * Colour is never the only carrier: each state also has an icon, and the badge
 * always renders its text.
 */
const STATE_ICONS = {
  past_due: 'i-heroicons-exclamation-triangle',
  trial_expired: 'i-heroicons-clock',
  canceling: 'i-heroicons-arrow-right-on-rectangle',
  trialing: 'i-heroicons-beaker',
  active: 'i-heroicons-check-circle',
  paused: 'i-heroicons-pause-circle',
  pause_scheduled: 'i-heroicons-pause-circle',
  ended: 'i-heroicons-minus-circle',
}

export function subscriptionStateIcon(state) {
  return STATE_ICONS[state] || 'i-heroicons-question-mark-circle'
}

export function subscriptionStateLabel(t, state, fallback = '—') {
  return translateEnum(t, 'admin.backoffice.subscriptions.state_', state, fallback)
}

/** The raw Paddle status, only ever shown as supporting detail. */
export function subscriptionStatusLabel(t, status, fallback = '—') {
  return translateEnum(t, 'admin.backoffice.subscriptions.status_', status, fallback)
}

export const ATTENTION_ICONS = {
  payment_failed: 'i-heroicons-credit-card',
  trial_expired: 'i-heroicons-clock',
  trial_ending: 'i-heroicons-clock',
  ending_soon: 'i-heroicons-arrow-right-on-rectangle',
}

export function subscriptionAttentionIcon(attention) {
  return ATTENTION_ICONS[attention] || 'i-heroicons-exclamation-circle'
}

export function subscriptionAttentionLabel(t, attention, fallback = '') {
  if (!attention) return fallback
  return translateEnum(t, 'admin.backoffice.subscriptions.attention_', attention, fallback)
}

/**
 * Plan name. `plan_family` is the tier the product maps to; without one there
 * is no catalog plan behind the row at all (enterprise contract, legacy
 * product, admin grant), which is a real answer and not a missing value.
 */
export function subscriptionPlanLabel(t, subscription, fallback = '—') {
  const family = subscription?.plan_family
  if (family) return translateEnum(t, 'admin.backoffice.subscriptions.family_', family, fallback)

  return subscription?.type === 'enterprise'
    ? t('admin.backoffice.subscriptions.family_enterprise')
    : t('admin.backoffice.subscriptions.plan_custom')
}

/**
 * Money, from integer minor units to something an operator can read out loud.
 *
 * Left in the locale's own direction on purpose. `Intl` already places the
 * shekel sign correctly for Hebrew and embeds the bidi marks that keep it
 * there; forcing `dir="ltr"` around a currency string is what actually moves
 * the symbol to the wrong side.
 */
export function formatMoney(minorUnits, currency = 'ILS', { locale = 'he' } = {}) {
  if (minorUnits === null || minorUnits === undefined || !Number.isFinite(Number(minorUnits))) return ''

  const major = Number(minorUnits) / 100
  // Whole shekels are the norm here; ".00" on every row is noise, but a real
  // fraction must never be rounded away.
  const fractionDigits = Number.isInteger(major) ? 0 : 2

  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(major)
  } catch {
    // An unknown ISO code makes Intl throw; a number with its code beside it is
    // still true, and a blank cell on a revenue screen is not.
    const amount = new Intl.NumberFormat(locale, {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(major)

    return `${amount} ${String(currency || '').toUpperCase()}`.trim()
  }
}

/** `month` / `year` → "לחודש" / "לשנה". */
export function intervalLabel(t, interval, fallback = '') {
  if (!interval) return fallback
  return translateEnum(t, 'admin.backoffice.subscriptions.interval_', interval, fallback)
}

/**
 * What the customer is charged, and how often — the two halves of the answer,
 * which are meaningless apart. "49" is not a price; "₪49 לחודש" is.
 *
 * `null` means the API has no catalog price for this row, which the caller
 * renders as "custom" rather than as zero.
 */
export function subscriptionAmount(t, price, { locale = 'he' } = {}) {
  if (!price || !Number.isFinite(Number(price.amount))) return null

  const currency = price.currency || 'ILS'
  const amount = formatMoney(price.amount, currency, { locale })
  const interval = intervalLabel(t, price.interval)

  return {
    amount,
    interval,
    // A yearly plan is billed once at twelve times the monthly rate, so the
    // headline number is not comparable with a monthly row's. The monthly
    // equivalent is what makes the column sortable-by-eye.
    monthlyEquivalent: price.interval === 'year'
      ? formatMoney(price.monthly_amount, currency, { locale })
      : null,
    quantity: Number(price.quantity) > 1 ? Number(price.quantity) : null,
  }
}

const DAY_MS = 86400000

/**
 * Days between now and an instant, counted on calendar-day boundaries in the
 * console's timezone.
 *
 * Elapsed milliseconds would call 23:00 today and 01:00 tomorrow "0 days
 * apart", which reads as "ends today" for something that ends tomorrow. The
 * question an operator is asking is about dates, so the arithmetic is too.
 */
export function daysUntil(iso, { now = Date.now(), timeZone = SUBSCRIPTION_TIME_ZONE } = {}) {
  const target = parseTimestamp(iso)
  if (!target) return null

  const startOfDay = (date) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date)
    const read = (type) => Number(parts.find((part) => part.type === type)?.value)

    return Date.UTC(read('year'), read('month') - 1, read('day'))
  }

  return Math.round((startOfDay(target) - startOfDay(new Date(now))) / DAY_MS)
}

/**
 * "בעוד 3 ימים" / "לפני חודשיים" — the form of the answer the question was
 * asked in. The exact timestamp is never replaced by this, only led with: the
 * caller keeps it in the cell's `title`.
 */
export function relativeDate(iso, { locale = 'he', now = Date.now(), timeZone = SUBSCRIPTION_TIME_ZONE } = {}) {
  const days = daysUntil(iso, { now, timeZone })
  if (days === null) return ''

  const [unit, size] = Math.abs(days) >= 365
    ? ['year', 365]
    : Math.abs(days) >= 45
      ? ['month', 30]
      : Math.abs(days) >= 14
        ? ['week', 7]
        : ['day', 1]

  try {
    // `numeric: 'auto'` is what turns "in 0 days" into "today" and "in 1 day"
    // into "tomorrow" — the phrasing a person would actually use.
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
      .format(unit === 'day' ? days : Math.round(days / size), unit)
  } catch {
    return ''
  }
}

/**
 * Absolute timestamp, always LTR: `sv-SE` yields `YYYY-MM-DD HH:MM`, which
 * reads and copies identically inside an RTL table.
 */
export function subscriptionDateTime(iso, { timeZone = SUBSCRIPTION_TIME_ZONE } = {}) {
  const date = parseTimestamp(iso)
  if (!date) return ''

  try {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  } catch {
    return String(iso)
  }
}

/**
 * The next thing that happens to this subscription, and what to call it.
 *
 * Trial end, pause date and cancellation date are three different facts, and a
 * column headed "ends" that shows whichever one is non-null tells an operator
 * the wrong thing about two of them. Which one matters follows from the state.
 *
 * A plainly active subscription has no date here: Paddle owns the renewal date
 * and Cashier does not mirror it locally, so inventing "renews in 30 days" from
 * the creation date would be a guess presented as a fact.
 *
 * @returns {{kind: string, iso: string|null}}
 */
export function subscriptionNextEvent(subscription) {
  const state = subscription?.state
  // The signature-form trial is a local grant with no `trial_ends_at`: its
  // trial ends on the grant's end date, which the API reports on `trial`.
  const trialEndsAt = subscription?.trial_ends_at || subscription?.trial?.ends_at || null
  const pausedAt = subscription?.paused_at || null
  const endsAt = subscription?.ends_at || null
  // A revoked local grant keeps its planned, possibly future, `ends_at`; the
  // API reports when an ended row really stopped as `ended_at`.
  const endedAt = subscription?.ended_at || endsAt

  if (subscription?.source === 'app_trial' && state === 'ended') {
    return { kind: endedAt ? 'trial_ended' : 'none', iso: endedAt }
  }

  switch (state) {
    case 'trialing':
      return { kind: trialEndsAt ? 'trial_ends' : 'none', iso: trialEndsAt }
    case 'trial_expired':
      return { kind: 'trial_ended', iso: trialEndsAt }
    case 'pause_scheduled':
      return { kind: 'pauses', iso: pausedAt }
    case 'paused':
      return { kind: pausedAt ? 'paused_since' : 'none', iso: pausedAt }
    case 'canceling':
      return { kind: 'ends', iso: endsAt }
    case 'ended':
      return { kind: endedAt ? 'ended' : 'none', iso: endedAt }
    case 'past_due':
      // A failing payment usually has no scheduled end yet; when Paddle has set
      // one, it is the date the customer loses access.
      return { kind: endsAt ? 'ends' : 'none', iso: endsAt }
    default:
      return { kind: endsAt ? 'ends' : 'none', iso: endsAt }
  }
}

export function subscriptionDateLabel(t, kind, fallback = '') {
  if (!kind || kind === 'none') return fallback
  return translateEnum(t, 'admin.backoffice.subscriptions.date_', kind, fallback)
}

/**
 * The customer, or an honest account of the fact that there isn't one.
 *
 * A subscription whose user row was deleted still costs the business money and
 * still appears on a Paddle invoice, so it stays on the list with its billable
 * id rather than disappearing — a row that vanishes is a reconciliation problem
 * nobody knows they have.
 */
export function subscriptionCustomer(t, subscription) {
  const user = subscription?.user

  if (user?.id) {
    return {
      name: user.name || user.email || `#${user.id}`,
      email: user.email || '',
      id: user.id,
      deleted: false,
    }
  }

  return {
    name: t('admin.backoffice.subscriptions.user_deleted'),
    email: '',
    id: subscription?.billable_id ?? null,
    deleted: true,
  }
}

/**
 * The signature-form trial and staff grants are local rows (`manual_…`) Paddle
 * has never heard of, so they have no Paddle page and no price. Saying so beats
 * a dead link and a "no catalog price" warning on a row that never had one.
 */
export function isLocalGrantSource(source) {
  return source === 'app_trial' || source === 'staff_grant'
}

export function subscriptionNoChargeLabel(t, source) {
  if (source === 'app_trial') return t('admin.backoffice.subscriptions.amount_none_trial')
  if (source === 'staff_grant') return t('admin.backoffice.subscriptions.amount_none_grant')
  return ''
}

const SOURCE_ICONS = Object.freeze({
  paid: 'i-heroicons-credit-card',
  paddle_trial: 'i-heroicons-credit-card',
  app_trial: 'i-heroicons-clock',
  staff_grant: 'i-heroicons-gift',
})

export function subscriptionSourceIcon(source) {
  return SOURCE_ICONS[source] || 'i-heroicons-question-mark-circle'
}

/** Paddle's own dashboard, for the operator who has to go and look. */
export function paddleSubscriptionUrl(paddleId) {
  const id = String(paddleId || '').trim()
  if (!id) return ''

  return `https://vendors.paddle.com/subscriptions-v2/${encodeURIComponent(id)}`
}
