import { describe, expect, it, vi } from 'vitest'
import { CHECKOUT_EVIDENCE_EVENTS, checkoutEvidenceProperties, createCheckoutEvidence } from '../../lib/billing/checkout-evidence'
import { createI18n } from 'vue-i18n'
import { auditActionLabel } from '../../lib/backoffice/audit'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

const attemptId = '11111111-1111-4111-8111-111111111111'
const transactionId = `txn_${'a'.repeat(26)}`

describe('checkout evidence contract', () => {
  it('renders translated audit labels at their actual evidence level', () => {
    for (const locale of ['en', 'he'] as const) {
      const i18n = createI18n({ legacy: false, locale, messages: { en, he } })
      for (const event of CHECKOUT_EVIDENCE_EVENTS) {
        const key = `admin.backoffice.audit.action_${event.replaceAll('.', '_')}`
        expect(i18n.global.te(key), key).toBe(true)
        expect(auditActionLabel(key => i18n.global.t(key), event)).toBe(i18n.global.t(key))
      }
      const rendered = auditActionLabel(key => i18n.global.t(key), 'transaction.completed')
      expect(rendered).toBe(locale === 'en' ? 'Provider transaction record completed' : 'רשומת עסקה הושלמה אצל הספק')
    }
  })

  it('retains only bounded context, never customer, URL, error text or money', () => {
    expect(checkoutEvidenceProperties({
      attempt_id: attemptId, transaction_id: transactionId, provider: 'paddle',
      plan_family: 'basic', billing_interval: 'yearly',
      customer: { email: 'private@billing.test' }, error: 'PRIVATE', total: 4900,
      source_surface: 'private@billing.test', url: '/forms/PRIVATE',
    })).toEqual({
      checkout_contract: 'checkout-evidence-v1', attempt_id: attemptId,
      transaction_id: transactionId, provider: 'paddle', plan_family: 'basic', billing_interval: 'yearly',
    })
  })

  it('keeps the gate of each trial email, so the funnel can tell them apart', () => {
    for (const gate of ['trial_midpoint_email', 'trial_email', 'trial_last_day_email']) {
      expect(checkoutEvidenceProperties({ source_surface: 'email', gate })).toMatchObject({ source_surface: 'email', gate })
    }
  })

  it('deduplicates each semantic stage within an attempt, not across retries', () => {
    const audit = vi.fn()
    const logEvent = vi.fn()
    const evidence = createCheckoutEvidence({ audit, logEvent, newId: () => attemptId })
    const attempt = evidence.begin({ provider: 'paddle' })
    attempt.emit('checkout.open_requested')
    attempt.emit('checkout.opened', { transaction_id: transactionId })
    attempt.emit('checkout.opened', { transaction_id: transactionId })
    attempt.emit('checkout.failed', { stage: 'payment', reason: 'payment_failed' })
    attempt.emit('checkout.failed', { stage: 'payment', reason: 'provider_error' })
    expect(audit.mock.calls.map(([event]) => event)).toEqual([
      'checkout.open_requested', 'checkout.opened', 'checkout.failed',
    ])
    expect(logEvent).toHaveBeenCalledTimes(3)
    expect(audit.mock.calls[1][1]).toMatchObject({
      url: '/redirect/checkout', path: '/redirect/checkout', title: '',
      properties: { transaction_id: transactionId, attempt_id: attemptId },
    })
  })

  it('never reports a browser payment or abandonment', () => {
    const audit = vi.fn()
    const logEvent = vi.fn()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const attempt = createCheckoutEvidence({ audit, logEvent, newId: () => attemptId }).begin()
    expect(attempt.emit('payment.completed')).toBe(false)
    expect(attempt.emit('checkout.abandoned')).toBe(false)
    expect(audit).not.toHaveBeenCalled()
    expect(logEvent).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  it('excludes disallowed actors and survives either unavailable telemetry sink', () => {
    const audit = vi.fn(() => { throw new Error('audit unavailable') })
    const logEvent = vi.fn()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const evidence = createCheckoutEvidence({ audit, logEvent, newId: () => attemptId })
    expect(evidence.track('pricing.viewed', {}, '/pricing')).toBe(true)
    expect(logEvent).toHaveBeenCalledOnce()
    const denied = createCheckoutEvidence({ audit, logEvent, allowed: () => false, newId: () => attemptId })
    expect(denied.track('pricing.viewed', {}, '/pricing')).toBe(false)
    expect(logEvent).toHaveBeenCalledOnce()
    error.mockRestore()
  })
})
