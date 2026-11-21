import { translateEnum } from './labels.js'

/**
 * Where an account's plan comes from, as the API classifies it
 * (`api/app/Service/Billing/BillingSource.php`).
 *
 * The client never re-derives the source from subscription columns. It only
 * names what the server sent, so the badge on a row always agrees with the
 * filter and the KPI that produced it.
 *
 *   paid          a real Paddle subscription, being charged
 *   paddle_trial  a Paddle checkout trial: card on file, charges at the end
 *   app_trial     the signature-form trial: no card, falls back to Free
 *   staff_grant   a plan a staff member granted by hand
 *   license       a self-hosted license
 */
export const TRIAL_SOURCES = Object.freeze(['paddle_trial', 'app_trial'])

export function isTrialSource(source) {
  return TRIAL_SOURCES.includes(source)
}

export function billingSourceLabel(t, source, fallback = '—') {
  return translateEnum(t, 'admin.backoffice.billing.source_', source, fallback)
}

/**
 * The trial still running on this account, or null. A past trial is history
 * for the detail panel, not a badge on the row.
 */
export function runningTrial(user) {
  const trial = user?.trial
  if (!trial || trial.outcome !== 'active') return null
  return isTrialSource(trial.kind) ? trial : null
}

/** "5 days left" / "Ends today". Empty when the API sent no count. */
export function trialDaysLeftLabel(t, daysLeft) {
  if (!Number.isInteger(daysLeft) || daysLeft < 0) return ''
  if (daysLeft === 0) return t('admin.backoffice.billing.trial_ends_today')
  return t('admin.backoffice.billing.trial_days_left', { count: daysLeft }, daysLeft)
}

/**
 * The badge an account gets beside its tier when it is not paying for it:
 * "Trial · no card · 5 days left", "Trial · card on file · Ends today",
 * "Staff grant". Null for a paying, licensed or Free account.
 *
 * Three days is the point the reminder email goes out
 * (`AdminSubscriptionService::REMINDER_DAYS`), so it is also where the badge
 * starts asking for attention.
 *
 * @returns {{kind: string, label: string, color: string, icon: string, testId: string}|null}
 */
export function billingSourceBadge(t, user) {
  const source = user?.billing_source
  const trial = runningTrial(user)

  if (trial && source === trial.kind) {
    const daysLeft = trialDaysLeftLabel(t, trial.days_left)
    const label = [billingSourceLabel(t, trial.kind), daysLeft].filter(Boolean).join(' · ')
    const urgent = Number.isInteger(trial.days_left) && trial.days_left <= 3

    return {
      kind: trial.kind,
      label,
      color: urgent ? 'warning' : 'neutral',
      icon: trial.kind === 'paddle_trial' ? 'i-heroicons-credit-card' : 'i-heroicons-clock',
      testId: 'users-trial-badge',
    }
  }

  if (source === 'staff_grant') {
    return {
      kind: source,
      label: billingSourceLabel(t, source),
      color: 'neutral',
      icon: 'i-heroicons-gift',
      testId: 'users-grant-badge',
    }
  }

  return null
}

export function trialOutcomeLabel(t, outcome, fallback = '—') {
  return translateEnum(t, 'admin.backoffice.billing.outcome_', outcome, fallback)
}

const TRIAL_OUTCOME_COLORS = Object.freeze({
  active: 'info',
  converted: 'success',
  extended: 'neutral',
  lapsed: 'neutral',
  payment_failed: 'error',
})

export function trialOutcomeColor(outcome) {
  return TRIAL_OUTCOME_COLORS[outcome] || 'neutral'
}
