import { translateEnum } from './labels.js'
import { parseTimestamp } from '../timestamps.js'

/**
 * A form is nominally `public` while already closed by date or by quota, and a
 * soft-deleted form still carries whatever visibility it had. Rendering the raw
 * column is how an operator ends up debugging a form nobody can reach, so every
 * surface that shows a form state goes through here.
 */
export const FORM_STATUS_COLORS = {
  public: 'success',
  draft: 'neutral',
  closed: 'warning',
  closed_by_date: 'warning',
  limit_reached: 'warning',
  deleted: 'error',
}

/**
 * The state the API computed, with a local fallback for payloads that predate
 * it (or for a row assembled client-side).
 */
export function formEffectiveState(row) {
  if (!row) return 'draft'
  if (row.effective_state) return row.effective_state
  if (row.deleted_at) return 'deleted'
  return row.visibility || 'draft'
}

export function formStatusColor(state) {
  return FORM_STATUS_COLORS[state] || 'neutral'
}

export function formStatusLabel(t, state) {
  return translateEnum(t, 'admin.backoffice.forms.status_', state)
}

export const FORM_RECORD_TIME_ZONE = 'Asia/Jerusalem'

/**
 * Timestamps on the form record read as `YYYY-MM-DD HH:MM`.
 *
 * `sv-SE` is not a language choice: it is the one widely-available locale that
 * renders ISO-ordered, zero-padded, all-LTR dates. On this console a timestamp
 * sits beside an id and a slug in a monospace column, gets compared against the
 * row above it, and is frequently pasted into a query — all of which want a
 * sortable fixed-width string rather than a spelled month. The wall clock is
 * the one the business runs on, so a support call about "this morning" lands on
 * the same morning the operator is reading.
 */
function formatFormDate(iso, options) {
  const date = parseTimestamp(iso)
  if (!date) return '—'
  try {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: FORM_RECORD_TIME_ZONE, ...options }).format(date)
  } catch {
    return iso
  }
}

export function formatRecordDateTime(iso) {
  return formatFormDate(iso, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export function formatRecordDay(iso) {
  return formatFormDate(iso, { year: 'numeric', month: '2-digit', day: '2-digit' })
}

export function formatRecordDayShort(iso) {
  return formatFormDate(iso, { month: '2-digit', day: '2-digit' })
}

export function formatRecordTime(iso) {
  return formatFormDate(iso, { hour: '2-digit', minute: '2-digit' })
}

export function formatRecordNumber(value) {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? new Intl.NumberFormat('he-IL').format(parsed) : '—'
}
