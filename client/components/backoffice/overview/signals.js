/**
 * Anomaly detection for the overview's attention panel.
 *
 * The overview's job is to answer "is anything on fire" in a glance, and the
 * fastest way to make that answer worthless is to raise a badge for a normal
 * condition. So every signal here is either a queue somebody has to work
 * (a failed admin action, a payment in arrears, a renewal coming up) or a
 * movement large enough that it cannot be sampling noise.
 *
 * The thresholds are deliberately conservative and combine a *relative* and an
 * *absolute* gate: 1 -> 3 sign-ups is a 200% "spike" that means nothing, so a
 * rate change also has to move a minimum number of accounts before it is worth
 * an operator's attention.
 *
 * Signals carry i18n keys rather than text: the caller renders them, so the
 * key-coverage test can see them and the copy stays with the rest of the tab.
 */

export const OVERVIEW_SIGNAL_THRESHOLDS = {
  // Below this baseline a ratio is not evidence of anything.
  minimumBaseline: 3,
  // ...and the absolute move has to be worth getting up for.
  minimumMove: 10,
  spikeMultiplier: 2,
  dropMultiplier: 0.5,
  unverifiedShare: 0.25,
  unverifiedBase: 20,
}
const WARNING = 'warning'
const INFO = 'info'

function toCount(value) {
  const count = Number(value)
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0
}

/**
 * @param {object} overview  The `/admin/overview` payload (possibly partial).
 * @returns {Array<{id: string, tone: string, icon: string, messageKey: string, params: object, to: string}>}
 */
export function buildOverviewSignals(overview) {
  const data = overview || {}
  const users = data.users || {}
  const audit = data.audit || {}
  const alerts = data.alerts || {}
  const subscriptions = data.subscriptions || {}
  const discountRequests = data.discount_requests || {}
  const signals = []

  /**
   * Leads everything: while OpenAI refuses the account, every author who asks
   * for AI is turned away right now. A panel reading "all clear" beside the
   * outage banner would contradict it.
   */
  if (data.ai_provider?.unavailable === true) {
    signals.push({
      id: 'ai_provider_unavailable',
      tone: WARNING,
      icon: 'i-heroicons-sparkles',
      messageKey: 'admin.backoffice.overview.signal_ai_provider_unavailable',
      params: {},
      to: '/admin/analytics',
    })
  }

  /**
   * The moderation queue leads. Everything else on this panel describes
   * something that already happened; this is the only entry that is a backlog
   * of work nobody has done yet, and a critical alert is an account actively
   * abusing the platform while the queue sits unread.
   */
  const criticalAlerts = toCount(alerts.critical)
  const openAlerts = toCount(alerts.unacknowledged)

  if (criticalAlerts > 0) {
    signals.push({
      id: 'alerts_critical',
      tone: WARNING,
      icon: 'i-heroicons-shield-exclamation',
      messageKey: 'admin.backoffice.overview.signal_alerts_critical',
      params: { count: criticalAlerts },
      to: '/admin/alerts?severity=critical&status=open',
    })
  }

  // Only worth its own row when it says something the critical row did not.
  if (openAlerts > criticalAlerts) {
    signals.push({
      id: 'alerts_open',
      tone: criticalAlerts > 0 ? INFO : WARNING,
      icon: 'i-heroicons-flag',
      messageKey: 'admin.backoffice.overview.signal_alerts_open',
      params: { count: openAlerts },
      to: '/admin/alerts?status=open',
    })
  }

  const pendingDiscountRequests = toCount(discountRequests.pending)
  if (pendingDiscountRequests > 0) {
    signals.push({
      id: 'discount_requests_pending',
      tone: isOlderThanDays(discountRequests.oldest_pending_at, 2) ? WARNING : INFO,
      icon: 'i-heroicons-academic-cap',
      messageKey: 'admin.backoffice.overview.signal_discount_requests_pending',
      params: { count: pendingDiscountRequests },
      to: '/admin/discount-requests',
    })
  }

  const auditFailures = toCount(audit.failures_24h)
  if (auditFailures > 0) {
    signals.push({
      id: 'audit_failures',
      tone: WARNING,
      icon: 'i-heroicons-exclamation-triangle',
      messageKey: 'admin.backoffice.overview.signal_audit_failures',
      params: { count: auditFailures },
      to: '/admin/audit?status=failure',
    })
  }

  const pastDue = toCount(subscriptions.past_due)
  if (pastDue > 0) {
    signals.push({
      id: 'subscriptions_past_due',
      tone: WARNING,
      icon: 'i-heroicons-credit-card',
      messageKey: 'admin.backoffice.overview.signal_subscriptions_past_due',
      params: { count: pastDue },
      to: '/admin/subscriptions?status=past_due',
    })
  }

  const signupMove = compareSignups(users)
  if (signupMove) signals.push(signupMove)

  // The subscriptions tab's own work queue. Failed payments already have
  // their own row above, so this one only appears when it adds something:
  // an expired trial, or a trial/cancellation landing inside a week.
  const attention = toCount(subscriptions.attention)
  if (attention > pastDue) {
    signals.push({
      id: 'subscriptions_attention',
      tone: INFO,
      icon: 'i-heroicons-clock',
      messageKey: 'admin.backoffice.overview.signal_subscriptions_attention',
      params: { count: attention },
      to: '/admin/subscriptions?status=attention',
    })
  }

  const blocked = toCount(users.blocked)
  if (blocked > 0) {
    signals.push({
      id: 'users_blocked',
      tone: INFO,
      icon: 'i-heroicons-no-symbol',
      messageKey: 'admin.backoffice.overview.signal_users_blocked',
      params: { count: blocked },
      to: '/admin/users?status=blocked',
    })
  }

  const unverified = toCount(users.unverified)
  const total = toCount(users.total)
  if (
    total >= OVERVIEW_SIGNAL_THRESHOLDS.unverifiedBase &&
    unverified / total >= OVERVIEW_SIGNAL_THRESHOLDS.unverifiedShare
  ) {
    signals.push({
      id: 'users_unverified',
      tone: INFO,
      icon: 'i-heroicons-envelope',
      messageKey: 'admin.backoffice.overview.signal_users_unverified',
      params: { count: unverified, percent: Math.round((unverified / total) * 100) },
      to: '/admin/users?status=unverified',
    })
  }

  // Warnings first; declaration order is otherwise preserved so the list does
  // not reshuffle itself between refreshes.
  return [
    ...signals.filter((signal) => signal.tone === WARNING),
    ...signals.filter((signal) => signal.tone !== WARNING),
  ]
}

function compareSignups(users) {
  const current = toCount(users.new_7d)
  const previous = toCount(users.previous_7d)
  const { minimumBaseline, minimumMove, spikeMultiplier, dropMultiplier } = OVERVIEW_SIGNAL_THRESHOLDS

  if (previous < minimumBaseline) return null
  if (Math.abs(current - previous) < minimumMove) return null

  if (current >= previous * spikeMultiplier) {
    return {
      id: 'signups_spike',
      tone: INFO,
      icon: 'i-heroicons-arrow-trending-up',
      messageKey: 'admin.backoffice.overview.signal_signups_spike',
      params: { percent: Math.round((current / previous - 1) * 100), count: current },
      to: '/admin/users?sort=newest',
    }
  }

  if (current <= previous * dropMultiplier) {
    return {
      id: 'signups_drop',
      tone: WARNING,
      icon: 'i-heroicons-arrow-trending-down',
      messageKey: 'admin.backoffice.overview.signal_signups_drop',
      params: { percent: Math.round((1 - current / previous) * 100), count: current },
      to: '/admin/users?sort=newest',
    }
  }

  return null
}

function isOlderThanDays(value, days, now = Date.now()) {
  if (!value) return false
  const timestamp = new Date(value).getTime()
  if (!Number.isFinite(timestamp)) return false
  return now - timestamp > days * 86400000
}
