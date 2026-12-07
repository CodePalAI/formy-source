import { describe, it, expect } from 'vitest'
import {
  buildOverviewSignals,
  OVERVIEW_SIGNAL_THRESHOLDS,
} from '../../components/backoffice/overview/signals.js'

/**
 * The attention panel is only worth reading if it stays quiet. Everything here
 * is about the negative case: a healthy instance, a tiny instance and a
 * half-loaded payload must all produce an empty list rather than a badge.
 */
function payload(overrides = {}) {
  return {
    users: { total: 100, unverified: 5, blocked: 0, new_7d: 10, previous_7d: 10, ...(overrides.users || {}) },
    audit: { failures_24h: 0, last_24h: 40, ...(overrides.audit || {}) },
    subscriptions: { past_due: 0, attention: 0, ...(overrides.subscriptions || {}) },
  }
}

const ids = (overview) => buildOverviewSignals(overview).map((signal) => signal.id)

describe('overview attention signals', () => {
  it('says nothing about a healthy instance', () => {
    expect(buildOverviewSignals(payload())).toEqual([])
  })

  it('survives a missing, empty or partial payload', () => {
    expect(buildOverviewSignals(undefined)).toEqual([])
    expect(buildOverviewSignals(null)).toEqual([])
    expect(buildOverviewSignals({})).toEqual([])
    // A section the server could not produce comes back null, not absent.
    expect(buildOverviewSignals({ users: null, audit: null, subscriptions: null })).toEqual([])
  })

  it('raises failed admin actions and failed payments as warnings, most urgent first', () => {
    const signals = buildOverviewSignals(payload({
      audit: { failures_24h: 3 },
      subscriptions: { past_due: 2, attention: 2 },
      users: { blocked: 4 },
    }))

    expect(signals.map((signal) => signal.id)).toEqual([
      'audit_failures',
      'subscriptions_past_due',
      'users_blocked',
    ])
    expect(signals.slice(0, 2).every((signal) => signal.tone === 'warning')).toBe(true)
    expect(signals[2].tone).toBe('info')
  })

  it('points every signal at the tab and filter that resolves it', () => {
    const byId = Object.fromEntries(
      buildOverviewSignals(payload({
        audit: { failures_24h: 1 },
        subscriptions: { past_due: 1, attention: 3 },
        users: { blocked: 1, total: 100, unverified: 40 },
      })).map((signal) => [signal.id, signal.to]),
    )

    expect(byId).toEqual({
      audit_failures: '/admin/audit?status=failure',
      subscriptions_past_due: '/admin/subscriptions?status=past_due',
      subscriptions_attention: '/admin/subscriptions?status=attention',
      users_blocked: '/admin/users?status=blocked',
      users_unverified: '/admin/users?status=unverified',
    })
  })

  it('does not repeat failed payments as a second, vaguer row', () => {
    // Every row in the attention queue is a failed payment: the queue adds
    // nothing the operator has not already been told.
    expect(ids(payload({ subscriptions: { past_due: 2, attention: 2 } })))
      .toEqual(['subscriptions_past_due'])

    expect(ids(payload({ subscriptions: { past_due: 2, attention: 5 } })))
      .toEqual(['subscriptions_past_due', 'subscriptions_attention'])
  })

  it('ignores sign-up movement on a baseline too small to mean anything', () => {
    // 1 -> 12 is a 1,100% "spike" on an instance nobody uses.
    expect(ids(payload({ users: { new_7d: 12, previous_7d: 1 } }))).toEqual([])
    // ...and a large baseline moving by a handful is noise, not a trend.
    expect(ids(payload({ users: { new_7d: 108, previous_7d: 100 } }))).toEqual([])
  })

  it('raises a sign-up spike only when both gates are cleared', () => {
    const signals = buildOverviewSignals(payload({ users: { new_7d: 60, previous_7d: 20 } }))

    expect(signals).toHaveLength(1)
    expect(signals[0]).toMatchObject({
      id: 'signups_spike',
      tone: 'info',
      params: { percent: 200, count: 60 },
      to: '/admin/users?sort=newest',
    })
  })

  it('treats a collapse in sign-ups as a warning', () => {
    const signals = buildOverviewSignals(payload({ users: { new_7d: 10, previous_7d: 40 } }))

    expect(signals).toHaveLength(1)
    expect(signals[0]).toMatchObject({
      id: 'signups_drop',
      tone: 'warning',
      params: { percent: 75, count: 10 },
    })
  })

  it('flags unverified accounts only once they are a real share of a real base', () => {
    const { unverifiedBase, unverifiedShare } = OVERVIEW_SIGNAL_THRESHOLDS

    // Small instance, same ratio: not evidence of a delivery problem.
    expect(ids(payload({ users: { total: unverifiedBase - 1, unverified: unverifiedBase - 1 } }))).toEqual([])

    const overview = payload({ users: { total: 100, unverified: unverifiedShare * 100 } })
    const signal = buildOverviewSignals(overview)[0]

    expect(signal).toMatchObject({ id: 'users_unverified', params: { count: 25, percent: 25 } })
  })

  it('never divides by zero on a brand new instance', () => {
    const signals = buildOverviewSignals({
      users: { total: 0, unverified: 0, blocked: 0, new_7d: 0, previous_7d: 0 },
      audit: { failures_24h: 0 },
      subscriptions: { past_due: 0, attention: 0 },
    })

    expect(signals).toEqual([])
    expect(JSON.stringify(signals)).not.toContain('null')
  })

  it('ignores negative or non-numeric counts rather than rendering them', () => {
    expect(ids(payload({
      audit: { failures_24h: -3 },
      subscriptions: { past_due: 'many', attention: null },
      users: { blocked: Number.NaN },
    }))).toEqual([])
  })
})

/**
 * The moderation queue is the only entry on this panel that is *outstanding
 * work* rather than a description of something that already happened, so it
 * leads — and it must survive an instance that has never had an alert at all.
 */
describe('moderation queue signals', () => {
  // Returns the *payload*, so it composes with both `ids()` and a direct
  // `buildOverviewSignals()` call without either double-applying the builder.
  const withAlerts = (alerts) => ({ ...payload(), alerts })

  it('stays quiet when the queue is empty or absent', () => {
    expect(ids(withAlerts({ total: 0, unacknowledged: 0, critical: 0 }))).toEqual([])
    // A section the server could not produce, and an instance predating alerts.
    expect(ids(withAlerts(null))).toEqual([])
    expect(ids(buildOverviewSignals(payload()))).toEqual([])
  })

  it('raises a critical alert as a warning, ahead of everything else', () => {
    const signals = buildOverviewSignals({
      ...payload({ audit: { failures_24h: 2 } }),
      alerts: { total: 3, unacknowledged: 1, critical: 1 },
    })

    expect(signals[0].id).toBe('alerts_critical')
    expect(signals[0].tone).toBe('warning')
    expect(signals[0].params).toEqual({ count: 1 })
    expect(signals[0].to).toBe('/admin/alerts?severity=critical&status=open')
  })

  it('does not repeat itself when every open alert is already the critical one', () => {
    expect(ids(withAlerts({ total: 2, unacknowledged: 2, critical: 2 })))
      .toEqual(['alerts_critical'])
  })

  it('adds the open queue only when it says something the critical row did not', () => {
    const signals = buildOverviewSignals(withAlerts({ total: 9, unacknowledged: 5, critical: 1 }))

    expect(signals.map((signal) => signal.id)).toEqual(['alerts_critical', 'alerts_open'])
    // Demoted to info: the urgent ones already have their own warning above.
    expect(signals.find((signal) => signal.id === 'alerts_open').tone).toBe('info')
  })

  it('warns about an unattended queue that has no critical entries', () => {
    const signals = buildOverviewSignals(withAlerts({ total: 4, unacknowledged: 4, critical: 0 }))

    expect(signals.map((signal) => signal.id)).toEqual(['alerts_open'])
    expect(signals[0].tone).toBe('warning')
    expect(signals[0].params).toEqual({ count: 4 })
  })

  it('ignores an acknowledged backlog', () => {
    // 40 handled alerts are history, not work.
    expect(ids(withAlerts({ total: 40, unacknowledged: 0, critical: 0 }))).toEqual([])
  })
})


describe('discount request queue signals', () => {
  it('stays quiet when no discount requests are pending', () => {
    expect(ids({ ...payload(), discount_requests: { pending: 0, oldest_pending_at: null } })).toEqual([])
  })

  it('raises pending discount requests as info while the queue is fresh', () => {
    const signals = buildOverviewSignals({
      ...payload(),
      discount_requests: { pending: 3, oldest_pending_at: new Date(Date.now() - 6 * 3600000).toISOString() },
    })

    expect(signals[0]).toMatchObject({
      id: 'discount_requests_pending',
      tone: 'info',
      icon: 'i-heroicons-academic-cap',
      messageKey: 'admin.backoffice.overview.signal_discount_requests_pending',
      params: { count: 3 },
      to: '/admin/discount-requests',
    })
  })

  it('warns when the oldest pending discount request is older than two days', () => {
    const signals = buildOverviewSignals({
      ...payload(),
      audit: { failures_24h: 1 },
      discount_requests: { pending: 2, oldest_pending_at: new Date(Date.now() - 3 * 86400000).toISOString() },
    })

    expect(signals.map((signal) => signal.id)).toEqual(['discount_requests_pending', 'audit_failures'])
    expect(signals[0].tone).toBe('warning')
  })
})

describe('AI provider outage signal', () => {
  it('leads the panel while the provider refuses the account', () => {
    const signals = buildOverviewSignals({
      ...payload({ audit: { failures_24h: 2 } }),
      ai_provider: { unavailable: true, unavailable_since: '2026-10-10T09:00:00+00:00', probe: null },
    })

    expect(signals[0]).toMatchObject({
      id: 'ai_provider_unavailable',
      tone: 'warning',
      to: '/admin/analytics',
    })
  })

  it('stays quiet when the provider answers or the block is missing', () => {
    expect(ids({ ...payload(), ai_provider: { unavailable: false, probe: { outcome: 'ok' } } })).toEqual([])
    expect(ids({ ...payload(), ai_provider: null })).toEqual([])
  })
})
