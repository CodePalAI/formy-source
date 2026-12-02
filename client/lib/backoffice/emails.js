/**
 * Presentation helpers for the admin email console.
 *
 * Kept out of the page component so the mapping from a status to how it looks
 * is stated once. The status vocabulary is the API's, defined on
 * `App\Models\Email\EmailMessage`; anything unrecognised falls through to a
 * neutral badge rather than rendering blank, so a status added on the server
 * before the client knows about it still shows up as itself.
 */

/**
 * Colour by what the operator should do about it, not by where the message sits
 * in its lifecycle.
 *
 * `suppressed` is deliberately neutral rather than a warning: the system
 * declining to email someone who unsubscribed is it working correctly, and
 * tinting those rows amber trains people to ignore amber.
 */
const STATUS_COLORS = {
  queued: 'neutral',
  sending: 'neutral',
  sent: 'info',
  delivered: 'success',
  bounced: 'error',
  complained: 'error',
  failed: 'error',
  suppressed: 'neutral',
  shadow: 'neutral',
  cancelled: 'neutral',
}

const STATUS_ICONS = {
  queued: 'i-heroicons-clock',
  sending: 'i-heroicons-paper-airplane',
  sent: 'i-heroicons-paper-airplane',
  delivered: 'i-heroicons-check-circle',
  bounced: 'i-heroicons-arrow-uturn-left',
  complained: 'i-heroicons-hand-raised',
  failed: 'i-heroicons-x-circle',
  suppressed: 'i-heroicons-no-symbol',
  shadow: 'i-heroicons-eye-slash',
  cancelled: 'i-heroicons-minus-circle',
}

const CATEGORY_ICONS = {
  transactional: 'i-heroicons-receipt-percent',
  lifecycle: 'i-heroicons-sparkles',
  marketing: 'i-heroicons-megaphone',
  operational: 'i-heroicons-wrench-screwdriver',
}

const EVENT_ICONS = {
  queued: 'i-heroicons-clock',
  sent: 'i-heroicons-paper-airplane',
  delivered: 'i-heroicons-check-circle',
  opened: 'i-heroicons-envelope-open',
  clicked: 'i-heroicons-cursor-arrow-rays',
  bounced: 'i-heroicons-arrow-uturn-left',
  complained: 'i-heroicons-hand-raised',
  delivery_delayed: 'i-heroicons-clock',
  rejected: 'i-heroicons-x-circle',
  send_failed: 'i-heroicons-x-circle',
  suppressed: 'i-heroicons-no-symbol',
  unsubscribed: 'i-heroicons-bell-slash',
}

export const emailStatusColor = (status) => STATUS_COLORS[status] || 'neutral'
export const emailStatusIcon = (status) => STATUS_ICONS[status] || 'i-heroicons-envelope'
export const emailCategoryIcon = (category) => CATEGORY_ICONS[category] || 'i-heroicons-envelope'
export const emailEventIcon = (type) => EVENT_ICONS[type] || 'i-heroicons-ellipsis-horizontal-circle'

/**
 * The statuses that mean something went wrong, used to tint a row.
 *
 * Mirrors the server's `attention` filter exactly. If the two drifted, the
 * filter would return a different set than the highlighting implies, and an
 * operator would reasonably conclude the filter was broken.
 */
const ATTENTION = new Set(['bounced', 'complained', 'failed'])

export const emailNeedsAttention = (status) => ATTENTION.has(status)

/**
 * Format a rate for display.
 *
 * `null` means there was no denominator — nothing was sent in this window — and
 * has to stay visibly distinct from a real zero. Rendering "0%" for "no data"
 * reads as a total delivery failure, which is the single most alarming thing
 * this screen can say, and it would be saying it about an idle system.
 */
export function emailRate(value, locale = 'he') {
  if (value === null || value === undefined) return '—'

  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(value / 100)
}

export function emailCount(value, locale = 'he') {
  return new Intl.NumberFormat(locale).format(Number(value) || 0)
}

/**
 * Colour for a rate, given what counts as bad for that particular metric.
 *
 * The thresholds are not shared, because the metrics are not comparable: a 5%
 * bounce rate is a deliverability emergency, while a 5% complaint rate is
 * catastrophic — SES suspends sending well below that. They follow the limits
 * AWS publishes for its reputation dashboard.
 */
export function emailRateTone(kind, value) {
  if (value === null || value === undefined) return 'neutral'

  const thresholds = {
    // Inverted: for delivery, higher is better.
    delivered: { good: 95, warn: 90, higherIsBetter: true },
    bounced: { good: 2, warn: 5 },
    complained: { good: 0.1, warn: 0.5 },
    failed: { good: 1, warn: 3 },
  }[kind]

  if (!thresholds) return 'neutral'

  if (thresholds.higherIsBetter) {
    if (value >= thresholds.good) return 'success'
    return value >= thresholds.warn ? 'warning' : 'error'
  }

  if (value <= thresholds.good) return 'success'
  return value <= thresholds.warn ? 'warning' : 'error'
}

/**
 * A template key rendered for humans.
 *
 * Keys are namespaced (`lifecycle.activation-1h`), and the namespace is already
 * carried by the category badge next to it, so showing it again in the label
 * costs horizontal space in a table that has none to spare.
 */
export function emailTemplateLabel(key) {
  if (!key) return '—'

  const [, ...rest] = key.split('.')
  const tail = rest.length ? rest.join('.') : key

  return tail.replace(/[-_]/g, ' ')
}

const TEMPLATE_STATUS_COLORS = {
  draft: 'neutral',
  active: 'success',
  archived: 'warning',
}

const TEMPLATE_STATUS_ICONS = {
  draft: 'i-heroicons-pencil-square',
  active: 'i-heroicons-check-badge',
  archived: 'i-heroicons-archive-box',
}

export const emailTemplateStatusColor = (status) => TEMPLATE_STATUS_COLORS[status] || 'neutral'
export const emailTemplateStatusIcon = (status) => TEMPLATE_STATUS_ICONS[status] || 'i-heroicons-document'

/**
 * Turn the API's variable map into the rows the picker renders.
 *
 * The API sends a flat map of fully-qualified path to metadata
 * (`'user.first_name' => { label, sample }`) because that is exactly how a path
 * is written inside a template. The picker groups by namespace, so this splits
 * each path once. Paths with no namespace — `unsubscribe_url` — are real and
 * fall into a group of their own rather than being dropped.
 */
export function flattenEmailVariables(variables) {
  return Object.entries(variables || {}).map(([path, meta]) => {
    const dot = path.indexOf('.')

    return {
      path,
      group: dot === -1 ? 'general' : path.slice(0, dot),
      field: dot === -1 ? path : path.slice(dot + 1),
      description: (meta && meta.label) || '',
      sample: meta ? meta.sample : undefined,
    }
  })
}

/**
 * Count what an author actually has to review before publishing.
 *
 * `validation_errors` arrives as an object keyed by locale, each holding an
 * array, so a plain `.length` would report the number of *locales* with a
 * problem rather than the number of problems.
 */
export function emailTemplateErrorCount(errors) {
  return Object.values(errors || {}).reduce(
    (total, list) => total + (Array.isArray(list) ? list.length : 0),
    0,
  )
}

/*
 * Suppression reasons.
 *
 * Coloured by what the operator should do about them, not by severity: a hard
 * bounce is a broken address and needs cleaning up, a complaint is a content
 * problem worth reading, and an unsubscribe is the system working correctly and
 * should not be painted as a fault.
 */
const SUPPRESSION_REASON_COLORS = {
  hard_bounce: 'error',
  complaint: 'warning',
  unsubscribe: 'neutral',
  manual: 'info',
  invalid: 'error',
}

const SUPPRESSION_REASON_ICONS = {
  hard_bounce: 'i-heroicons-no-symbol',
  complaint: 'i-heroicons-hand-thumb-down',
  unsubscribe: 'i-heroicons-bell-slash',
  manual: 'i-heroicons-user',
  invalid: 'i-heroicons-exclamation-circle',
}

export const emailSuppressionReasonColor = (reason) => SUPPRESSION_REASON_COLORS[reason] || 'neutral'
export const emailSuppressionReasonIcon = (reason) =>
  SUPPRESSION_REASON_ICONS[reason] || 'i-heroicons-shield-exclamation'

/**
 * Automation status.
 *
 * `shadow` gets its own treatment rather than sharing "not live" with paused,
 * because the two are opposites in the only way that matters: a paused journey
 * is doing nothing, and a shadow journey is enrolling people and silently
 * deciding what it would have sent them. Reading one as the other is how a
 * cutover goes wrong.
 */
const AUTOMATION_STATUS_COLORS = {
  draft: 'neutral',
  shadow: 'info',
  active: 'success',
  paused: 'warning',
}

const AUTOMATION_STATUS_ICONS = {
  draft: 'i-heroicons-pencil-square',
  shadow: 'i-heroicons-eye',
  active: 'i-heroicons-play-circle',
  paused: 'i-heroicons-pause-circle',
}

const AUTOMATION_STEP_ICONS = {
  wait: 'i-heroicons-clock',
  send: 'i-heroicons-paper-airplane',
  condition: 'i-heroicons-funnel',
  exit: 'i-heroicons-arrow-right-on-rectangle',
}

export const emailAutomationStatusColor = (status) => AUTOMATION_STATUS_COLORS[status] || 'neutral'
export const emailAutomationStatusIcon = (status) =>
  AUTOMATION_STATUS_ICONS[status] || 'i-heroicons-rectangle-stack'
export const emailAutomationStepIcon = (type) =>
  AUTOMATION_STEP_ICONS[type] || 'i-heroicons-square-3-stack-3d'

/**
 * A wait in words.
 *
 * Steps are stored in minutes because that is what the scheduler needs, but
 * "4320 minutes" is unreadable at a glance and reading it wrong — three days
 * versus three hours — is a mistake with a customer on the other end.
 */
export function emailWaitLabel(minutes, t) {
  const value = Number(minutes) || 0
  if (value % (60 * 24) === 0) {
    return t('admin.backoffice.email_automations.wait_days', { count: value / (60 * 24) })
  }
  if (value % 60 === 0) {
    return t('admin.backoffice.email_automations.wait_hours', { count: value / 60 })
  }
  return t('admin.backoffice.email_automations.wait_minutes', { count: value })
}

/**
 * Percentage of the runs that entered a journey which reached a given step.
 *
 * Returns null rather than 0 for an empty journey so the UI can say "no runs
 * yet" instead of drawing a bar at zero, which reads as failure.
 */
export function emailFunnelShare(reached, total) {
  if (!total) return null
  return Math.round((reached / total) * 100)
}

/**
 * Campaign statuses.
 *
 * `sending` is the only one that is *doing* something, and it is the only one
 * with an accent colour, so a screen with a live campaign on it is visibly
 * different from one without.
 */
const BROADCAST_STATUS_COLORS = {
  draft: 'neutral',
  scheduled: 'info',
  sending: 'primary',
  paused: 'warning',
  sent: 'success',
  cancelled: 'error',
}

const BROADCAST_STATUS_ICONS = {
  draft: 'i-heroicons-pencil-square',
  scheduled: 'i-heroicons-calendar-days',
  sending: 'i-heroicons-paper-airplane',
  paused: 'i-heroicons-pause-circle',
  sent: 'i-heroicons-check-circle',
  cancelled: 'i-heroicons-x-circle',
}

export const emailBroadcastStatusColor = (status) => BROADCAST_STATUS_COLORS[status] || 'neutral'
export const emailBroadcastStatusIcon = (status) =>
  BROADCAST_STATUS_ICONS[status] || 'i-heroicons-megaphone'

const RECIPIENT_STATUS_COLORS = {
  pending: 'neutral',
  claimed: 'info',
  sent: 'success',
  skipped: 'warning',
  failed: 'error',
  uncertain: 'warning',
}

export const emailRecipientStatusColor = (status) => RECIPIENT_STATUS_COLORS[status] || 'neutral'

export function emailBroadcastReasonLabel(reason, t, hasTranslation) {
  if (!reason) return ''
  const key = `admin.backoffice.email_broadcasts.reasons.${reason}`
  return hasTranslation(key) ? t(key) : reason
}

export function emailAutomationRunReasonLabel(reason, t, hasTranslation) {
  if (!reason) return ''
  const [code, ...detail] = reason.split(':')
  const key = `admin.backoffice.email_automations.run_reasons.${code}`
  return hasTranslation(key) ? t(key, { detail: detail.join(':') }) : reason
}

/**
 * Which transitions are offered for a campaign in this state.
 *
 * Derived from the status rather than listed per button, so a state that
 * cannot be sent from is one that offers no send button — instead of one that
 * offers a button which 422s.
 */
export function emailBroadcastActions(status) {
  switch (status) {
    case 'draft':
      return ['schedule', 'send']
    case 'scheduled':
      return ['send', 'unschedule']
    case 'sending':
      return ['pause', 'stop']
    case 'paused':
      return ['resume', 'stop']
    default:
      return []
  }
}

/**
 * How far through a campaign is, as a percentage.
 *
 * Null before the audience is locked: there is no denominator yet, and a 0%
 * on a campaign that has not started reads as one that has stalled.
 */
export function emailBroadcastProgress(broadcast) {
  const total = Number(broadcast?.total_recipients) || 0
  if (!total) return null
  const resolved =
    (Number(broadcast?.sent_count) || 0) +
    (Number(broadcast?.failed_count) || 0) +
    (Number(broadcast?.uncertain_count) || 0) +
    (Number(broadcast?.skipped_count) || 0)
  return Math.round((resolved / total) * 100)
}

// The API's remaining count is pending/claimed work, never uncertain outcomes.
// This legacy-named helper estimates minimum scheduler cycles, not a deadline.
export function emailBroadcastEtaMinutes(broadcast) {
  const rate = Number(broadcast?.throttle_per_minute) || 0
  const remaining = Number(broadcast?.remaining) || 0
  if (rate <= 0 || remaining <= 0) return null
  return Math.ceil(remaining / rate)
}

/**
 * A one-line description of an audience clause.
 *
 * Built from the same catalogue the API validates against, so a filter the UI
 * can describe is one the resolver implements.
 */
export function emailFilterLabel(clause, catalog, t) {
  const spec = catalog?.[clause?.key]
  const label = spec?.label || clause?.key || ''
  const value = spec?.type === 'boolean' ? emailAudienceBooleanValue(clause?.value) : clause?.value

  if (value === true) return label
  if (value === false) return t('admin.backoffice.email_broadcasts.filter_not', { filter: label })

  if (Array.isArray(value)) {
    return `${label}: ${value.join(', ')}`
  }

  if (value && typeof value === 'object') {
    const parts = []
    if (value.min !== undefined && value.min !== null && value.min !== '') parts.push(`≥ ${value.min}`)
    if (value.max !== undefined && value.max !== null && value.max !== '') parts.push(`≤ ${value.max}`)
    return parts.length ? `${label}: ${parts.join(', ')}` : label
  }

  return label
}

export function emailAudienceBooleanValue(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : value
  if ([true, 1, '1', 'true', 'yes', 'on'].includes(normalized)) return true
  if ([false, 0, '0', 'false', 'no', 'off'].includes(normalized)) return false
  return undefined
}

/**
 * The audience clause editor keeps a different shape than the wire does.
 *
 * A `range` needs both bounds present so the two number inputs have something
 * to bind to, even when only one is set. An `ids` list is edited as text, so a
 * half-typed number survives a keystroke instead of vanishing. Both collapse
 * back to the wire shape on the way out.
 *
 * The catalogue that says which type a key is arrives over the network, so it
 * can be absent when a saved filter is first hydrated. A row built without it
 * holds the wire value verbatim and round-trips unchanged, which is what makes
 * it safe to re-derive the row once the types are known.
 */
export function toEditableClause(clause, filters, uid) {
  const spec = (filters || []).find((filter) => filter.key === clause?.key)
  const value = clause?.value

  return {
    uid,
    key: clause?.key || '',
    value:
      spec?.type === 'range'
        ? { min: value?.min ?? null, max: value?.max ?? null }
        : spec?.type === 'select_multiple'
          ? [...(Array.isArray(value) ? value : [])]
          : value,
    raw: spec?.type === 'ids' && Array.isArray(value) ? value.join(', ') : '',
  }
}

export function editableClauseValue(clause, filters) {
  const spec = (filters || []).find((filter) => filter.key === clause?.key)

  if (spec?.type === 'ids') {
    return String(clause.raw || '')
      .split(',')
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isInteger(n) && n > 0)
  }

  if (spec?.type === 'range') {
    const range = {}
    if (clause.value?.min !== null && clause.value?.min !== '') range.min = clause.value.min
    if (clause.value?.max !== null && clause.value?.max !== '') range.max = clause.value.max
    return range
  }

  return clause.value
}

export function editableClausesToFilter(clauses, filters) {
  return {
    all: (clauses || [])
      .filter((clause) => clause.key)
      .map((clause) => ({ key: clause.key, value: editableClauseValue(clause, filters) })),
  }
}
