/**
 * @fileoverview Pure helpers describing how a field's prefill configuration
 * turns into an initial form value.
 *
 * These live outside the composables so the editor preview can re-apply a
 * prefill the moment its configuration changes (toggling "prefill with today's
 * date", editing the prefill text, ...) instead of only at form initialization.
 */

import { format, startOfDay } from 'date-fns'
import { currentTimeValue } from './time-picker.js'

// Mirrors DateInput's `outputDateFormat` default: a local wall-clock time plus
// the local UTC offset, which is what every picker-produced date looks like.
const PICKER_OUTPUT_FORMAT = "yyyy-MM-dd'T'HH:mm:ssXXX"

/**
 * Stamps "today" the way the date picker itself would: a local wall-clock value
 * carrying the local UTC offset.
 *
 * `new Date().toISOString()` (what upstream used) produces a `…Z` instant, and
 * the API formats stored dates with Carbon under `app.timezone = UTC`. In
 * Israel (UTC+2/+3) every form opened after ~21:00 local therefore reported the
 * *previous* day in submission emails, CSV exports and PDFs, while the form and
 * the submissions table — both parsed in the browser's zone — showed the right
 * one. Emitting the picker's own format keeps every reader in agreement.
 *
 * A date-only field is stamped at local midnight so it does not smuggle a
 * meaningless time into the submission.
 *
 * @param {Object} field - Form field configuration
 * @returns {String}
 */
const stampToday = (field) => {
  const now = new Date()
  return format(field?.with_time ? now : startOfDay(now), PICKER_OUTPUT_FORMAT)
}

/**
 * Resolves the value a field's prefill configuration should produce.
 * Returns `undefined` when the field has no prefill configured.
 *
 * @param {Object} field - Form field configuration
 * @returns {*} The prefill value, or undefined when there is none
 */
export const resolvePrefillValue = (field) => {
  if (!field || typeof field !== 'object' || !field.id) return undefined

  if (field.type === 'date' && field.prefill_today) {
    // "Hours only" reuses the same toggle to mean "prefill with the current
    // time": there is no calendar, so the field stores a bare `HH:mm`.
    return field.time_only ? currentTimeValue() : stampToday(field)
  }

  // Falsy prefills (null, '', false, 0) are treated as "no prefill", matching
  // the historical initialization behaviour.
  if (!field.prefill) return undefined

  if (field.type === 'matrix') {
    return typeof field.prefill === 'object' ? { ...field.prefill } : undefined
  }

  return field.prefill
}

/**
 * Stable fingerprint of everything that can change a field's prefill value.
 * Used to detect *configuration* changes without re-applying a prefill on every
 * unrelated edit (important for `prefill_today`, whose resolved value is a
 * fresh timestamp on every call).
 *
 * @param {Object} field - Form field configuration
 * @returns {String}
 */
export const prefillSignature = (field) => {
  if (!field || typeof field !== 'object' || !field.id) return ''

  try {
    return JSON.stringify({
      type: field.type ?? null,
      // "Hours only" keeps the toggle, but it now means "prefill with the
      // current time" rather than today's date.
      today: field.type === 'date' && field.prefill_today === true,
      // Flipping "hours only" changes the *shape* of a today-prefill (a full
      // timestamp vs a bare `HH:mm`), so it has to be part of the signature.
      timeOnly: field.time_only === true,
      prefill: field.prefill ?? null,
    })
  } catch {
    // Cyclic / non-serializable prefill: fall back to a signature that always
    // differs so the value is re-applied rather than silently going stale.
    return `${field.type}:${Date.now()}`
  }
}

/**
 * Fingerprint of the prefill configuration of a whole form, cheap enough to be
 * used as a watcher source.
 *
 * @param {Object} formConfig - Form configuration
 * @returns {String}
 */
export const formPrefillSignature = (formConfig) => {
  const properties = formConfig?.properties
  if (!Array.isArray(properties)) return ''

  return properties
    .map(field => `${field?.id ?? ''}${prefillSignature(field)}`)
    .join('|')
}

/**
 * True for values that mean "the field is empty".
 *
 * Several inputs refuse to hold `null`: `MatrixInput` rewrites it to `{}` and
 * `FileInput` writes `[]` back through its `files` watcher. Without this, a
 * matrix or file prefill that was cleared once looked like a value the
 * respondent had typed, and every later prefill edit was skipped.
 *
 * Only arrays and plain objects are inspected for emptiness: a `Date`, `File`
 * or any other class instance carries its data outside its own enumerable keys,
 * so counting them would wrongly report a real value as empty.
 *
 * @param {*} value
 * @returns {Boolean}
 */
export const isEmptyPrefillValue = (value) => {
  if (value === null || value === undefined || value === '') return true
  if (Array.isArray(value)) return value.length === 0
  if (typeof value !== 'object') return false

  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return false

  return Object.keys(value).length === 0
}

/**
 * Loose equality used to decide whether the current form value is still the one
 * we prefilled (i.e. the respondent has not touched it).
 *
 * @param {*} a
 * @param {*} b
 * @returns {Boolean}
 */
export const isSamePrefillValue = (a, b) => {
  if (a === b) return true
  if (a === null || a === undefined || b === null || b === undefined) return false
  if (typeof a === 'object' && typeof b === 'object') {
    try {
      return JSON.stringify(a) === JSON.stringify(b)
    } catch {
      return false
    }
  }
  return false
}

/**
 * Tracks which values were written by a prefill so they can be re-applied when
 * the prefill configuration changes — without ever overwriting a value the
 * respondent actually edited.
 *
 * Kept free of Vue/framework concerns so it can be reasoned about (and tested)
 * on its own.
 *
 * @param {Object} accessors
 * @param {Function} accessors.getProperties - Returns the form's field list
 * @param {Function} accessors.getValue - (fieldId) => current value
 * @param {Function} accessors.setValue - (fieldId, value) => void
 * @param {Function} [accessors.normalizeValue] - (field, value) => stored value
 */
export const createPrefillTracker = ({
  getProperties,
  getValue,
  setValue,
  normalizeValue = (field, value) => value,
}) => {
  const applied = new Map()

  const fields = () => {
    const properties = getProperties()
    return Array.isArray(properties) ? properties.filter(field => field?.id) : []
  }

  const reset = () => applied.clear()

  /**
   * Applies prefills to empty fields and records the configuration they came
   * from. Pass `{ apply: false }` to only record (values came from elsewhere,
   * e.g. a loaded submission).
   */
  const capture = ({ apply = true } = {}) => {
    fields().forEach(field => {
      const rawValue = resolvePrefillValue(field)
      const value = rawValue === undefined ? undefined : normalizeValue(field, rawValue)
      applied.set(field.id, { signature: prefillSignature(field), value })

      // Never override an existing value: URL params, pending submissions and
      // loaded submissions all win over a prefill.
      if (!apply || value === undefined || getValue(field.id) != null) return
      // Write the normalized value (option names rather than option ids): the
      // pending-submission path has no normalization pass after this, so a raw
      // select id would reach the input and render as a blank selection.
      setValue(field.id, value)
    })
  }

  /**
   * Re-applies prefills whose configuration changed since the last capture/sync.
   * @returns {Array<String>} ids of the fields whose value changed
   */
  const sync = () => {
    const changed = []
    const seenIds = new Set()

    fields().forEach(field => {
      seenIds.add(field.id)

      const signature = prefillSignature(field)
      const previous = applied.get(field.id)

      // Unchanged configuration: leave the field alone. Notably this keeps a
      // `prefill_today` timestamp stable across unrelated edits.
      if (previous && previous.signature === signature) return

      const currentValue = getValue(field.id)
      const isUntouched = isEmptyPrefillValue(currentValue)
        || (previous !== undefined && isSamePrefillValue(currentValue, previous.value))

      const rawValue = resolvePrefillValue(field)
      const nextValue = rawValue === undefined ? undefined : normalizeValue(field, rawValue)
      applied.set(field.id, { signature, value: nextValue })

      if (!isUntouched) return

      if (nextValue === undefined) {
        // Prefill removed — clear the value we had put there.
        if (!isEmptyPrefillValue(currentValue)) {
          setValue(field.id, null)
          changed.push(field.id)
        }
        return
      }

      if (isSamePrefillValue(currentValue, nextValue)) return
      setValue(field.id, nextValue)
      changed.push(field.id)
    })

    // Drop bookkeeping for deleted fields.
    for (const fieldId of [...applied.keys()]) {
      if (!seenIds.has(fieldId)) applied.delete(fieldId)
    }

    return changed
  }

  return { reset, capture, sync }
}
