import { israelDate } from './status.js'

/**
 * The starting values of "ערכים לכל השורות" for a new round.
 *
 * A value is never carried from the last round silently. Dates start at today.
 * A field the form fills by default starts with that default. A value the
 * last two rounds agreed on (the treasurer's name, the kind of payment) is
 * likely to stay the same, so it is filled in and labelled as coming from
 * last time. Anything else from last time, such as last month's "עבור", is
 * only offered as a suggestion the owner taps to use.
 */
export const PERIOD_NAME = /(עבור|חודש|תקופ|שנה|רבעון|מועד|תאריך|month|period|quarter|year|date|\bfor\b)/iu

/**
 * @param {Array<object>} fields the shared fields, in form order
 * @param {{ last?: object|null, previous?: object|null, today?: string }} history
 * @returns {{ values: Record<string, any>, origins: Record<string, 'today'|'form'|'previous'>, suggestions: Record<string, any> }}
 */
export function initialSharedValues(fields, { last = null, previous = null, today = israelDate() } = {}) {
  const values = {}
  const origins = {}
  const suggestions = {}

  for (const field of fields ?? []) {
    const id = field.id

    if (field.type === 'date' && !field.date_range && !field.time_only) {
      values[id] = field.with_time ? null : today
      if (values[id]) origins[id] = 'today'
      const earlier = last?.[id]
      if (earlier && earlier !== today && field.with_time) suggestions[id] = earlier
      continue
    }

    const earlier = last?.[id]
    const stable = earlier !== undefined && earlier !== null && earlier !== ''
      && previous && sameValue(previous[id], earlier)
      && !PERIOD_NAME.test(String(field.name ?? ''))

    if (stable) {
      values[id] = earlier
      origins[id] = 'previous'
      continue
    }

    const fallback = formDefault(field)
    if (fallback !== undefined) {
      values[id] = fallback
      origins[id] = 'form'
    }

    if (earlier !== undefined && earlier !== null && earlier !== '' && !sameValue(earlier, values[id])) {
      suggestions[id] = earlier
    }
  }

  return { values, origins, suggestions }
}

function formDefault(field) {
  const prefill = field?.prefill
  if (prefill === undefined || prefill === null || prefill === '') return undefined
  if (Array.isArray(prefill) && prefill.length === 0) return undefined
  return prefill
}

export function sameValue(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    return JSON.stringify(a ?? []) === JSON.stringify(b ?? [])
  }
  return String(a ?? '') === String(b ?? '')
}
