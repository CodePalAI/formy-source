/**
 * Presentation helpers for the audit log tab.
 *
 * Kept out of the page component so the parts that are easy to get subtly
 * wrong — timezone boundaries, enum labelling, relative time — are plain
 * functions that can be tested directly.
 */

import { translateEnum } from './labels.js'
import { parseTimestamp } from '../timestamps.js'

/**
 * The console renders every audit timestamp in Israel local time, so the date
 * range filter has to cut the day on the same boundary. Sending a bare
 * `2026-07-30` would have the API (which runs in UTC) start the day three hours
 * late, quietly excluding everything an operator did before 03:00.
 */
export const AUDIT_TIME_ZONE = 'Asia/Jerusalem'

/**
 * Audit enum values are dotted (`admin.user.viewed`), and vue-i18n reads a dot
 * as a nesting separator — `action_admin.user.viewed` would look for three
 * levels of message object that do not exist. Flattening the separators keeps
 * every action on a single, real key.
 */
export function auditEnumKey(value) {
  return String(value ?? '').trim().replace(/[.\-\s]+/g, '_')
}

/**
 * Every one of these goes through `translateEnum`, so a value the backend grows
 * later renders as a humanised token rather than putting a raw
 * `admin.backoffice.audit.status_…` key in front of an operator.
 */
export function auditActionLabel(t, action, fallback = '—') {
  return translateEnum(t, 'admin.backoffice.audit.action_', auditEnumKey(action), fallback)
}

export function auditStatusLabel(t, status, fallback = '—') {
  return translateEnum(t, 'admin.backoffice.audit.status_', auditEnumKey(status), fallback)
}

export function auditRoleLabel(t, role, fallback = '—') {
  return translateEnum(t, 'admin.backoffice.audit.role_', auditEnumKey(role), fallback)
}

export function auditTargetTypeLabel(t, type, fallback = '—') {
  // `App\Models\Forms\Form`, `Form` and `form` are all written into this column.
  return translateEnum(t, 'admin.backoffice.audit.target_', auditEnumKey(normalizeAuditTargetType(type)), fallback)
}

export function auditCategoryLabel(t, category, fallback = '—') {
  return translateEnum(t, 'admin.backoffice.audit.category_', auditEnumKey(category), fallback)
}

export function auditActorTypeLabel(t, actorType, fallback = '—') {
  return translateEnum(t, 'admin.backoffice.audit.actor_type_', auditEnumKey(actorType), fallback)
}

export function auditDeviceLabel(t, device, fallback = '—') {
  return translateEnum(t, 'admin.backoffice.audit.device_', auditEnumKey(device), fallback)
}

/**
 * Colour per category, so a page of mixed events is scannable without reading
 * a word of it. Not load-bearing — the badge always carries its label too —
 * because colour alone is not an accessible signal.
 */
const CATEGORY_COLORS = {
  admin: 'primary',
  auth: 'info',
  security: 'error',
  form: 'success',
  submission: 'success',
  integration: 'warning',
  billing: 'warning',
  workspace: 'info',
  navigation: 'neutral',
  system: 'neutral',
}

export function auditCategoryColor(category) {
  return CATEGORY_COLORS[String(category ?? '').trim()] || 'neutral'
}

/**
 * Strip the origin from a stored URL for display.
 *
 * Every row shares the same host, so showing it spends the column's width on
 * the one part that never varies and pushes the path — the thing being compared
 * — out of view.
 */
export function auditShortUrl(url) {
  const raw = String(url ?? '').trim()
  if (!raw) return ''

  try {
    const parsed = new URL(raw)
    return `${parsed.pathname}${parsed.search}` || '/'
  } catch {
    return raw
  }
}

/**
 * How long a page was open, in the shortest form that is still honest.
 * Sub-second durations are reported as `<1s` rather than rounded to zero, which
 * would read as "not measured".
 */
export function auditDuration(ms) {
  const value = Number(ms)
  if (!Number.isFinite(value) || value <= 0) return ''
  if (value < 1000) return '<1s'
  if (value < 60000) return `${Math.round(value / 1000)}s`
  if (value < 3600000) return `${Math.round(value / 60000)}m`
  return `${(value / 3600000).toFixed(1)}h`
}

/**
 * The canonical short token for a target type. The column holds `user`, `User`
 * and `App\Models\User` interchangeably, and a deep link from another tab will
 * use whichever spelling that tab happens to know — so everything that has to
 * *compare* two spellings goes through here first.
 */
export function normalizeAuditTargetType(value) {
  return String(value ?? '').trim().split('\\').pop().toLowerCase()
}

/**
 * Resolve an arbitrary spelling of a target type onto the one the endpoint
 * actually reported, so a link carrying `target_type=User` selects the `user`
 * option instead of leaving the control looking untouched while the log behind
 * it is filtered.
 */
export function matchAuditTargetType(value, candidates = []) {
  const wanted = normalizeAuditTargetType(value)
  if (!wanted || wanted === 'all') return ''

  return candidates.find((candidate) => normalizeAuditTargetType(candidate) === wanted) || ''
}

/**
 * Offset, in milliseconds, between an instant and how a zone spells it.
 */
function zoneOffset(utcMs, timeZone) {
  // The parts only go down to seconds, so the comparison has to as well —
  // otherwise the sub-second remainder is folded into the "offset" and leaks
  // back into the boundary.
  const base = Math.floor(utcMs / 1000) * 1000

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(base))

  const read = (type) => Number(parts.find((part) => part.type === type)?.value)
  // Some engines spell midnight as hour 24.
  const asUtc = Date.UTC(read('year'), read('month') - 1, read('day'), read('hour') % 24, read('minute'), read('second'))

  return asUtc - base
}

/**
 * Turn a `YYYY-MM-DD` an operator picked into the exact instant that day starts
 * or ends in `timeZone`.
 *
 * The offset is resolved twice: the first pass can land on the wrong side of a
 * DST change (the offset *at* the boundary is not necessarily the offset of the
 * boundary), and re-reading it at the corrected instant converges.
 */
export function zonedDayBoundary(date, { endOfDay = false, timeZone = AUDIT_TIME_ZONE } = {}) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? '').trim())
  if (!match) return ''

  const wall = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    endOfDay ? 23 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0,
  )

  if (!Number.isFinite(wall)) return ''

  let offset = zoneOffset(wall, timeZone)
  offset = zoneOffset(wall - offset, timeZone)

  return new Date(wall - offset).toISOString()
}

/**
 * The date an instant fell on, in the console's timezone — the value a
 * `<input type="date">` expects back.
 */
export function zonedDateInput(instant, timeZone = AUDIT_TIME_ZONE) {
  if (instant === null || instant === undefined || instant === '') return ''

  const date = parseTimestamp(instant)
  if (!date) return ''

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)

  const read = (type) => parts.find((part) => part.type === type)?.value
  return `${read('year')}-${read('month')}-${read('day')}`
}

/** `YYYY-MM-DD` for today, or for `days` days ago, in the console's timezone. */
export function auditDayOffset(days = 0, { now = Date.now(), timeZone = AUDIT_TIME_ZONE } = {}) {
  return zonedDateInput(new Date(now - days * 86400000), timeZone)
}

/**
 * Selects whose "no opinion" option is the literal string `all`. Free-text
 * filters are deliberately excluded: an operator searching for the word "all"
 * should get results, not a silently unfiltered list.
 */
const ANY_VALUE_KEYS = [
  'actor_id',
  'actor_role',
  'actor_type',
  'action',
  'category',
  'target_type',
  'status',
  'device',
  'country',
]

/**
 * Filter state as the API wants it: sentinels dropped, calendar days widened
 * into the instants that bound them in the console's timezone.
 */
export function auditFilterParams(filters, { timeZone = AUDIT_TIME_ZONE } = {}) {
  const params = {}

  for (const [key, value] of Object.entries(filters || {})) {
    if (value === null || value === undefined || value === '') continue
    if (value === 'all' && ANY_VALUE_KEYS.includes(key)) continue

    // Deep links and pasted ids arrive padded; a whitespace-only `target_id`
    // would otherwise read as "scoped" here while the API ignored it.
    const trimmed = typeof value === 'string' ? value.trim() : value
    if (trimmed === '') continue

    params[key] = trimmed
  }

  // `false` is a real filter value everywhere else in the console, but here it
  // is the *unset* state of a toggle: "not only rows with a search term" means
  // "no opinion", not "only rows without one". Sending it would silently hide
  // every page view.
  if (params.has_search === false || params.has_search === 'false') delete params.has_search

  const from = zonedDayBoundary(filters?.from, { endOfDay: false, timeZone })
  const to = zonedDayBoundary(filters?.to, { endOfDay: true, timeZone })

  if (from) params.from = from
  else delete params.from

  if (to) params.to = to
  else delete params.to

  return params
}

const RELATIVE_UNITS = [
  ['year', 365 * 86400000],
  ['month', 30 * 86400000],
  ['week', 7 * 86400000],
  ['day', 86400000],
  ['hour', 3600000],
  ['minute', 60000],
]

/**
 * "לפני 3 שעות" beats a bare timestamp for the scanning an operator actually
 * does; the exact instant stays one hover away.
 */
export function auditRelativeTime(iso, { locale = 'he', now = Date.now(), justNow = '' } = {}) {
  // `new Date(null)` is the epoch, not an invalid date — a missing timestamp
  // would otherwise render as "57 years ago".
  if (iso === null || iso === undefined || iso === '') return ''

  const ms = parseTimestamp(iso)?.getTime()
  if (!Number.isFinite(ms)) return ''

  const diff = ms - now
  if (Math.abs(diff) < 45000) return justNow

  const [unit, size] = RELATIVE_UNITS.find(([, span]) => Math.abs(diff) >= span) || ['minute', 60000]

  try {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
      .format(Math.round(diff / size), unit)
  } catch {
    return justNow
  }
}

/**
 * Absolute timestamp, always LTR: `sv-SE` yields `YYYY-MM-DD HH:MM:SS`, which
 * sorts, copies and reads the same way inside an RTL table.
 */
export function auditDateTime(iso, timeZone = AUDIT_TIME_ZONE) {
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
      second: '2-digit',
    }).format(date)
  } catch {
    return String(iso)
  }
}

/**
 * Where an audit target lives in the console, or `null` when it has no tab of
 * its own. Only ever built from a resolved target: linking to a record that has
 * since been deleted would send an operator to a dead end.
 */
export function auditTargetLink(target) {
  if (!target || target.state !== 'found') return null

  const reference = target.reference ? String(target.reference) : ''

  switch (target.type) {
    case 'user':
      return `/admin/lookup?identifier=${encodeURIComponent(reference || String(target.id ?? ''))}`
    case 'form':
      return reference ? `/admin/forms/${encodeURIComponent(reference)}` : null
    case 'workspace':
      return reference ? `/admin/workspaces?q=${encodeURIComponent(reference)}` : null
    case 'subscription':
      return reference ? `/admin/subscriptions?q=${encodeURIComponent(reference)}` : null
    default:
      return null
  }
}

/**
 * `meta` is attacker-influenced in the general case (it can carry a form title,
 * a reason string, a user agent). It is rendered as text, never as HTML, and
 * pretty-printed so a nested payload stays readable.
 */
export function auditMetaText(meta) {
  if (meta === null || meta === undefined) return ''
  if (typeof meta === 'string') return meta
  if (Array.isArray(meta) && meta.length === 0) return ''
  if (typeof meta === 'object' && Object.keys(meta).length === 0) return ''

  try {
    return JSON.stringify(meta, null, 2)
  } catch {
    return String(meta)
  }
}
