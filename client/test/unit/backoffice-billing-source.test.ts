import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import {
  billingSourceBadge,
  billingSourceLabel,
  isTrialSource,
  runningTrial,
  trialDaysLeftLabel,
  trialOutcomeColor,
  trialOutcomeLabel,
} from '../../lib/backoffice/billing.js'
import {
  isLocalGrantSource,
  subscriptionNextEvent,
  subscriptionNoChargeLabel,
  subscriptionSourceIcon,
} from '../../lib/backoffice/subscriptions.js'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

/**
 * Plan source is the one billing fact the backoffice names but never derives:
 * the API classifies (BillingSource.php) and these helpers only put words on
 * it. What can still go wrong client-side is a badge that calls a trial paid,
 * a past trial that keeps its countdown, or a key that is missing in one
 * locale and renders raw.
 */
function translators(locale: 'en' | 'he') {
  const i18n = createI18n({ legacy: false, locale, messages: { en, he } })
  return (key: string, params?: Record<string, unknown>, plural?: number) => (
    plural === undefined ? i18n.global.t(key, params || {}) : i18n.global.t(key, params || {}, plural)
  )
}

const tEn = translators('en')
const tHe = translators('he')

const trial = (overrides: Record<string, unknown> = {}) => ({
  kind: 'app_trial',
  tier: 'basic',
  outcome: 'active',
  days_left: 5,
  ...overrides,
})

describe('billing source labels', () => {
  it('names every source the API can send, in both locales', () => {
    for (const source of ['paid', 'paddle_trial', 'app_trial', 'staff_grant', 'license']) {
      for (const t of [tEn, tHe]) {
        const label = billingSourceLabel(t, source)
        expect(label, source).not.toContain('admin.backoffice')
        expect(label.length).toBeGreaterThan(0)
      }
    }
  })

  it('tells the two trials apart by whether a card is on file', () => {
    expect(billingSourceLabel(tEn, 'paddle_trial')).toBe('Trial · card on file')
    expect(billingSourceLabel(tEn, 'app_trial')).toBe('Trial · no card')
    expect(billingSourceLabel(tHe, 'paddle_trial')).not.toBe(billingSourceLabel(tHe, 'app_trial'))
  })

  it('treats only the two trial kinds as trials', () => {
    expect(['paddle_trial', 'app_trial'].every(isTrialSource)).toBe(true)
    expect(['paid', 'staff_grant', 'license', null, undefined].some(isTrialSource)).toBe(false)
  })

  it('degrades an unknown source to a readable word', () => {
    expect(billingSourceLabel(tEn, 'partner_deal')).toBe('Partner deal')
    expect(billingSourceLabel(tEn, null)).toBe('—')
  })
})

describe('trial countdown', () => {
  it('pluralises the days left and says when it is the last day', () => {
    expect(trialDaysLeftLabel(tEn, 1)).toBe('1 day left')
    expect(trialDaysLeftLabel(tEn, 5)).toBe('5 days left')
    expect(trialDaysLeftLabel(tEn, 0)).toBe('Ends today')
    expect(trialDaysLeftLabel(tHe, 1)).toBe(he.admin.backoffice.billing.trial_days_left.split(' | ')[0])
    expect(trialDaysLeftLabel(tHe, 5)).toContain('5')
  })

  it('says nothing when the API sent no count', () => {
    expect(trialDaysLeftLabel(tEn, null)).toBe('')
    expect(trialDaysLeftLabel(tEn, undefined)).toBe('')
    expect(trialDaysLeftLabel(tEn, -1)).toBe('')
  })

  it('only counts down a trial that is still running', () => {
    expect(runningTrial({ trial: trial() })).toMatchObject({ kind: 'app_trial' })
    for (const outcome of ['converted', 'lapsed', 'extended', 'payment_failed']) {
      expect(runningTrial({ trial: trial({ outcome }) }), outcome).toBeNull()
    }
    expect(runningTrial({ trial: null })).toBeNull()
  })
})

describe('plan source badge', () => {
  it('labels a cardless trial with its countdown', () => {
    expect(billingSourceBadge(tEn, { billing_source: 'app_trial', trial: trial() })).toMatchObject({
      kind: 'app_trial',
      label: 'Trial · no card · 5 days left',
      color: 'neutral',
      testId: 'users-trial-badge',
    })
  })

  it('asks for attention from the day the reminder email goes out', () => {
    expect(billingSourceBadge(tEn, { billing_source: 'paddle_trial', trial: trial({ kind: 'paddle_trial', days_left: 3 }) }))
      .toMatchObject({ label: 'Trial · card on file · 3 days left', color: 'warning' })
    expect(billingSourceBadge(tEn, { billing_source: 'app_trial', trial: trial({ days_left: 4 }) }).color).toBe('neutral')
  })

  it('marks a staff grant, including a trial a staff member extended', () => {
    expect(billingSourceBadge(tEn, { billing_source: 'staff_grant', trial: trial({ outcome: 'extended', days_left: null }) }))
      .toMatchObject({ kind: 'staff_grant', label: 'Staff grant', testId: 'users-grant-badge' })
  })

  it('has no badge for paying, licensed or Free accounts', () => {
    expect(billingSourceBadge(tEn, { billing_source: 'paid', trial: trial({ outcome: 'converted' }) })).toBeNull()
    expect(billingSourceBadge(tEn, { billing_source: 'license' })).toBeNull()
    expect(billingSourceBadge(tEn, { billing_source: null, trial: trial({ outcome: 'lapsed' }) })).toBeNull()
    expect(billingSourceBadge(tEn, {})).toBeNull()
  })
})

describe('trial outcome', () => {
  it('names and colours every outcome', () => {
    const outcomes = ['active', 'converted', 'extended', 'lapsed', 'payment_failed']
    for (const t of [tEn, tHe]) {
      const labels = outcomes.map((outcome) => trialOutcomeLabel(t, outcome))
      expect(new Set(labels).size).toBe(outcomes.length)
      for (const label of labels) expect(label).not.toContain('admin.backoffice')
    }
    expect(trialOutcomeColor('converted')).toBe('success')
    expect(trialOutcomeColor('payment_failed')).toBe('error')
    expect(trialOutcomeColor('something_new')).toBe('neutral')
  })
})

describe('subscription rows by source', () => {
  it('ends a signature-form trial on its grant end date', () => {
    expect(subscriptionNextEvent({
      state: 'trialing',
      source: 'app_trial',
      trial_ends_at: null,
      ends_at: '2026-04-01T00:00:00Z',
      trial: { kind: 'app_trial', ends_at: '2026-04-01T00:00:00Z' },
    })).toEqual({ kind: 'trial_ends', iso: '2026-04-01T00:00:00Z' })
  })

  it('calls a finished signature-form trial a trial that ended', () => {
    expect(subscriptionNextEvent({ state: 'ended', source: 'app_trial', ends_at: '2026-01-01T00:00:00Z' }))
      .toEqual({ kind: 'trial_ended', iso: '2026-01-01T00:00:00Z' })
    expect(subscriptionNextEvent({ state: 'ended', source: 'staff_grant', ends_at: '2026-01-01T00:00:00Z' }))
      .toEqual({ kind: 'ended', iso: '2026-01-01T00:00:00Z' })
  })

  it('dates a revoked grant to its revocation, not its planned end', () => {
    // Revoking only cancels the row; `ends_at` keeps the future planned date.
    const revoked = { state: 'ended', ends_at: '2026-05-01T00:00:00Z', ended_at: '2026-03-02T10:00:00Z' }

    expect(subscriptionNextEvent({ ...revoked, source: 'app_trial' }))
      .toEqual({ kind: 'trial_ended', iso: '2026-03-02T10:00:00Z' })
    expect(subscriptionNextEvent({ ...revoked, source: 'staff_grant' }))
      .toEqual({ kind: 'ended', iso: '2026-03-02T10:00:00Z' })
  })

  it('knows a local grant has no Paddle page and no charge', () => {
    expect(isLocalGrantSource('app_trial')).toBe(true)
    expect(isLocalGrantSource('staff_grant')).toBe(true)
    expect(isLocalGrantSource('paid')).toBe(false)
    expect(isLocalGrantSource('paddle_trial')).toBe(false)

    expect(subscriptionNoChargeLabel(tEn, 'app_trial')).toBe('No charge · trial')
    expect(subscriptionNoChargeLabel(tHe, 'staff_grant')).toBe(he.admin.backoffice.subscriptions.amount_none_grant)
    // A Paddle trial has a real price, charged when the trial ends.
    expect(subscriptionNoChargeLabel(tEn, 'paddle_trial')).toBe('')
    expect(subscriptionNoChargeLabel(tEn, 'paid')).toBe('')
  })

  it('gives every source an icon', () => {
    for (const source of ['paid', 'paddle_trial', 'app_trial', 'staff_grant']) {
      expect(subscriptionSourceIcon(source)).toMatch(/^i-heroicons-/)
    }
  })
})
