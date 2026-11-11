import { describe, it, expect } from 'vitest'
import {
  SUBSCRIPTION_STATES,
  daysUntil,
  formatMoney,
  intervalLabel,
  paddleSubscriptionUrl,
  relativeDate,
  subscriptionAmount,
  subscriptionAttentionLabel,
  subscriptionCustomer,
  subscriptionDateLabel,
  subscriptionDateTime,
  subscriptionNextEvent,
  subscriptionPlanLabel,
  subscriptionStateColor,
  subscriptionStateIcon,
  subscriptionStateLabel,
} from '../../lib/backoffice/subscriptions.js'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * A stand-in for vue-i18n's `t`: resolves against the real locale file and,
 * exactly like vue-i18n, hands the key straight back when nothing matches.
 */
function translator(messages: Record<string, unknown>) {
  return (key: string): string => {
    const resolved = key.split('.').reduce<unknown>((node, segment) => {
      if (node && typeof node === 'object' && segment in (node as Record<string, unknown>)) {
        return (node as Record<string, unknown>)[segment]
      }
      return undefined
    }, messages)

    return typeof resolved === 'string' ? resolved : key
  }
}

const t = translator(he)
const tEn = translator(en)

describe('money formatting', () => {
  /**
   * The API sends integer minor units. Rendering them as whole shekels is a
   * 100x error on a number an operator reads out to a customer, so this is the
   * single most important assertion in the file.
   */
  it('reads minor units as minor units', () => {
    expect(formatMoney(4900, 'ILS', { locale: 'he' })).toContain('49')
    expect(formatMoney(4900, 'ILS', { locale: 'he' })).not.toContain('4,900')
    expect(formatMoney(9900, 'ILS', { locale: 'en' })).toBe('₪99')
    expect(formatMoney(94800, 'ILS', { locale: 'en' })).toBe('₪948')
  })

  it('keeps a real fraction and drops a fake one', () => {
    // Whole shekels are the norm; ".00" on every row is noise.
    expect(formatMoney(9900, 'ILS', { locale: 'en' })).not.toContain('.')
    expect(formatMoney(9950, 'ILS', { locale: 'en' })).toBe('₪99.50')
  })

  it('puts the shekel sign where Hebrew puts it', () => {
    const hebrew = formatMoney(9900, 'ILS', { locale: 'he' })

    expect(hebrew).toContain('₪')
    expect(hebrew).toContain('99')
    // Intl embeds the bidi marks that hold the sign in place. Forcing the
    // string LTR is what actually moves the symbol to the wrong side, so the
    // helper must not be doing it.
    expect(hebrew).toMatch(/[\u200e\u200f]/)
  })

  it('honours a currency that is not the shekel', () => {
    expect(formatMoney(9900, 'USD', { locale: 'en' })).toBe('$99')
    expect(formatMoney(9900, 'EUR', { locale: 'en' })).toBe('€99')
  })

  it('still shows the number when the currency code is unusable', () => {
    // `Intl` throws on a non-ISO code; a blank cell on a revenue screen is
    // worse than a number with its code beside it.
    const rendered = formatMoney(9900, 'shekels', { locale: 'en' })

    expect(rendered).toContain('99')
    expect(rendered).toContain('SHEKELS')
  })

  it('renders nothing for a missing amount', () => {
    expect(formatMoney(null, 'ILS')).toBe('')
    expect(formatMoney(undefined, 'ILS')).toBe('')
    expect(formatMoney(Number.NaN, 'ILS')).toBe('')
  })

  it('renders a zero amount rather than treating it as absent', () => {
    // A 100%-discounted subscription is genuinely ₪0, which is a fact worth
    // showing; only a *missing* price is unknown.
    expect(formatMoney(0, 'ILS', { locale: 'en' })).toBe('₪0')
  })
})

describe('amount, interval and their relationship', () => {
  it('pairs the amount with how often it is charged', () => {
    const monthly = subscriptionAmount(t, {
      currency: 'ILS',
      amount: 9900,
      monthly_amount: 9900,
      interval: 'month',
      quantity: 1,
    }, { locale: 'he' })

    expect(monthly?.amount).toContain('99')
    expect(monthly?.interval).toBe(he.admin.backoffice.subscriptions.interval_month)
    // A monthly plan needs no "per month equivalent" — it is one.
    expect(monthly?.monthlyEquivalent).toBeNull()
  })

  it('shows what a yearly plan works out to per month', () => {
    const yearly = subscriptionAmount(t, {
      currency: 'ILS',
      amount: 79 * 12 * 100,
      monthly_amount: 7900,
      interval: 'year',
      quantity: 1,
    }, { locale: 'en' })

    expect(yearly?.amount).toBe('₪948')
    expect(yearly?.interval).toBe(he.admin.backoffice.subscriptions.interval_year)
    // Without this an operator comparing a yearly row to a monthly one reads
    // ₪948 against ₪99 and concludes the yearly customer is worth ten times as
    // much.
    expect(yearly?.monthlyEquivalent).toBe('₪79')
  })

  it('surfaces seat count only when there is more than one', () => {
    const single = subscriptionAmount(t, { currency: 'ILS', amount: 9900, monthly_amount: 9900, interval: 'month', quantity: 1 })
    const team = subscriptionAmount(t, { currency: 'ILS', amount: 29700, monthly_amount: 29700, interval: 'month', quantity: 3 })

    expect(single?.quantity).toBeNull()
    expect(team?.quantity).toBe(3)
  })

  it('reports no amount at all rather than zero when there is no catalog price', () => {
    expect(subscriptionAmount(t, null)).toBeNull()
    expect(subscriptionAmount(t, { currency: 'ILS', interval: 'month' })).toBeNull()
  })

  it('labels both intervals in both locales', () => {
    expect(intervalLabel(t, 'month')).toBe(he.admin.backoffice.subscriptions.interval_month)
    expect(intervalLabel(tEn, 'year')).toBe(en.admin.backoffice.subscriptions.interval_year)
    expect(intervalLabel(t, null)).toBe('')
  })
})

describe('state presentation', () => {
  it('reserves error colouring for the state that is losing money now', () => {
    expect(subscriptionStateColor('past_due')).toBe('error')

    // A finished subscription is not a fault. Colouring every cancellation red
    // trains operators to ignore red.
    expect(subscriptionStateColor('ended')).toBe('neutral')
    expect(subscriptionStateColor('active')).toBe('success')
    expect(subscriptionStateColor('trialing')).toBe('info')
    expect(subscriptionStateColor('canceling')).toBe('warning')
    expect(subscriptionStateColor('paused')).toBe('neutral')
  })

  it('gives no healthy state an alarming colour', () => {
    for (const state of ['active', 'trialing', 'paused', 'pause_scheduled', 'ended']) {
      expect(subscriptionStateColor(state)).not.toBe('error')
    }
  })

  it('pairs every state with an icon as well as a colour', () => {
    for (const state of SUBSCRIPTION_STATES) {
      expect(subscriptionStateIcon(state)).toMatch(/^i-heroicons-/)
    }
  })

  it('translates every state in both locales', () => {
    for (const state of SUBSCRIPTION_STATES) {
      const hebrew = subscriptionStateLabel(t, state)
      const english = subscriptionStateLabel(tEn, state)

      expect(hebrew).not.toContain('admin.backoffice')
      expect(english).not.toContain('admin.backoffice')
      expect(hebrew.length).toBeGreaterThan(0)
    }
  })

  it('degrades an unknown state to something readable', () => {
    // Paddle can grow a status we do not know yet; the API passes it through
    // rather than mislabelling it, and an operator must not be shown a raw key.
    expect(subscriptionStateLabel(t, 'billing_hold')).toBe('Billing hold')
    expect(subscriptionStateLabel(t, null)).toBe('—')
  })

  it('translates every attention reason in both locales', () => {
    for (const reason of ['payment_failed', 'trial_expired', 'trial_ending', 'ending_soon']) {
      expect(subscriptionAttentionLabel(t, reason)).not.toContain('admin.backoffice')
      expect(subscriptionAttentionLabel(tEn, reason)).not.toContain('admin.backoffice')
    }

    expect(subscriptionAttentionLabel(t, null)).toBe('')
  })
})

describe('plan naming', () => {
  it('names the tier when there is one', () => {
    expect(subscriptionPlanLabel(t, { plan_family: 'pro' })).toBe(he.admin.backoffice.subscriptions.family_pro)
    expect(subscriptionPlanLabel(tEn, { plan_family: 'lite' })).toBe(en.admin.backoffice.subscriptions.family_lite)
  })

  it('calls an uncatalogued subscription custom rather than blank', () => {
    expect(subscriptionPlanLabel(t, { plan_family: null, type: 'default' }))
      .toBe(he.admin.backoffice.subscriptions.plan_custom)
    expect(subscriptionPlanLabel(t, { plan_family: null, type: 'enterprise' }))
      .toBe(he.admin.backoffice.subscriptions.family_enterprise)
  })
})

describe('which date matters', () => {
  const cases: Array<[string, Record<string, unknown>, string, string | null]> = [
    ['a trial names its trial end', { state: 'trialing', trial_ends_at: '2026-04-01T00:00:00Z' }, 'trial_ends', '2026-04-01T00:00:00Z'],
    ['a lapsed trial says so in the past tense', { state: 'trial_expired', trial_ends_at: '2026-01-01T00:00:00Z' }, 'trial_ended', '2026-01-01T00:00:00Z'],
    ['a winding-down subscription names its end', { state: 'canceling', ends_at: '2026-05-01T00:00:00Z' }, 'ends', '2026-05-01T00:00:00Z'],
    ['a finished one is past tense too', { state: 'ended', ends_at: '2026-01-01T00:00:00Z' }, 'ended', '2026-01-01T00:00:00Z'],
    ['a scheduled pause names when it starts', { state: 'pause_scheduled', paused_at: '2026-06-01T00:00:00Z' }, 'pauses', '2026-06-01T00:00:00Z'],
    ['a paused one says how long it has been', { state: 'paused', paused_at: '2026-01-01T00:00:00Z' }, 'paused_since', '2026-01-01T00:00:00Z'],
    ['a failing payment with a cutoff shows the cutoff', { state: 'past_due', ends_at: '2026-04-15T00:00:00Z' }, 'ends', '2026-04-15T00:00:00Z'],
    ['a failing payment without one shows nothing', { state: 'past_due' }, 'none', null],
    // Cashier does not mirror Paddle's renewal date locally, so there is
    // genuinely nothing to show — and guessing one from `created_at` would be
    // a fabrication on the screen people trust for money.
    ['a healthy subscription has no date to show', { state: 'active' }, 'none', null],
    ['a trial with no end date has none either', { state: 'trialing' }, 'none', null],
  ]

  it.each(cases)('%s', (_name, row, kind, iso) => {
    expect(subscriptionNextEvent(row)).toEqual({ kind, iso })
  })

  it('labels each kind differently so three facts are not one column', () => {
    const labels = ['trial_ends', 'trial_ended', 'ends', 'ended', 'pauses', 'paused_since']
      .map((kind) => subscriptionDateLabel(t, kind))

    expect(new Set(labels).size).toBe(labels.length)
    for (const label of labels) expect(label).not.toContain('admin.backoffice')
  })
})

describe('relative dates', () => {
  const now = Date.parse('2026-03-10T09:00:00Z')

  it('counts calendar days, not elapsed hours', () => {
    // 23:00 Jerusalem today and 01:00 tomorrow are two hours apart and one day
    // apart. The operator is asking a calendar question.
    const lateTonight = '2026-03-10T21:00:00Z'
    const earlyTomorrow = '2026-03-10T23:30:00Z'

    expect(daysUntil(lateTonight, { now })).toBe(0)
    expect(daysUntil(earlyTomorrow, { now })).toBe(1)
  })

  it('phrases the near future the way a person would', () => {
    expect(relativeDate('2026-03-10T12:00:00Z', { locale: 'en', now })).toBe('today')
    expect(relativeDate('2026-03-11T12:00:00Z', { locale: 'en', now })).toBe('tomorrow')
    expect(relativeDate('2026-03-13T12:00:00Z', { locale: 'en', now })).toBe('in 3 days')
    expect(relativeDate('2026-03-09T12:00:00Z', { locale: 'en', now })).toBe('yesterday')
  })

  it('answers in Hebrew for the Hebrew console', () => {
    expect(relativeDate('2026-03-13T12:00:00Z', { locale: 'he', now })).toContain('3')
    expect(relativeDate('2026-03-10T12:00:00Z', { locale: 'he', now })).toBe('היום')
  })

  it('widens the unit as the distance grows', () => {
    // Weeks up to about six, then months: "in 6 weeks" is more useful than
    // "next month", but "in 52 days" is not.
    expect(relativeDate('2026-04-01T12:00:00Z', { locale: 'en', now })).toContain('weeks')
    expect(relativeDate('2026-05-05T12:00:00Z', { locale: 'en', now })).toContain('month')
    expect(relativeDate('2027-06-01T12:00:00Z', { locale: 'en', now })).toContain('year')
  })

  it('says nothing rather than something wrong for a missing date', () => {
    expect(relativeDate(null, { now })).toBe('')
    expect(relativeDate('not a date', { now })).toBe('')
    expect(daysUntil(null, { now })).toBeNull()
  })

  it('keeps the exact timestamp available and LTR', () => {
    // `sv-SE` yields YYYY-MM-DD HH:MM, which reads and copies identically
    // inside an RTL table.
    expect(subscriptionDateTime('2026-03-10T09:00:00Z')).toBe('2026-03-10 11:00')
    expect(subscriptionDateTime(null)).toBe('')
  })
})

describe('the customer behind the row', () => {
  it('reads the owner when there is one', () => {
    const customer = subscriptionCustomer(t, {
      user: { id: 42, name: 'Sharon Hintz', email: 'sharon@example.com' },
      billable_id: 42,
    })

    expect(customer).toEqual({ name: 'Sharon Hintz', email: 'sharon@example.com', id: 42, deleted: false })
  })

  it('falls back to the email, then the id, before showing nothing', () => {
    expect(subscriptionCustomer(t, { user: { id: 7, email: 'x@example.com' } }).name).toBe('x@example.com')
    expect(subscriptionCustomer(t, { user: { id: 7 } }).name).toBe('#7')
  })

  it('states plainly that a deleted owner is deleted', () => {
    // The charge still exists in Paddle, so the row still exists here; it must
    // say why it has no name instead of rendering an empty cell.
    const orphan = subscriptionCustomer(t, { user: null, billable_id: 99 })

    expect(orphan.deleted).toBe(true)
    expect(orphan.id).toBe(99)
    expect(orphan.name).toBe(he.admin.backoffice.subscriptions.user_deleted)
    expect(orphan.name).not.toContain('admin.backoffice')
  })
})

describe('paddle deep link', () => {
  it('points at the subscription in the vendor dashboard', () => {
    expect(paddleSubscriptionUrl('sub_123')).toBe('https://vendors.paddle.com/subscriptions-v2/sub_123')
  })

  it('escapes anything unexpected and skips an empty id', () => {
    expect(paddleSubscriptionUrl('sub/../evil')).toBe('https://vendors.paddle.com/subscriptions-v2/sub%2F..%2Fevil')
    expect(paddleSubscriptionUrl('')).toBe('')
    expect(paddleSubscriptionUrl(null)).toBe('')
  })
})
