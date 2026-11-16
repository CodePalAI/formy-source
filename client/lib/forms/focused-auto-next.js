const AUTO_NEXT_FIELD_TYPES = new Set([
  'checkbox',
  'date',
  'multi_select',
  'rating',
  'scale',
  'select',
])

/**
 * Pause between a single-click answer registering and the slide advancing.
 *
 * Advancing on the same tick makes a mis-click uncorrectable: the respondent
 * never sees which option they hit. FocusedSelectorInput already waited 300ms
 * for its selection animation, so the other single-click inputs match it to
 * keep the perceived latency uniform.
 */
export const AUTO_ADVANCE_FEEDBACK_MS = 300

export function shouldAutoAdvanceFocusedField({ featureEnabled, fieldType, autoNext, offersRemember = false } = {}) {
  if (!AUTO_NEXT_FIELD_TYPES.has(fieldType)) return true
  // The click only answers the question; advancing would hide the
  // remember-on-device control the respondent may want to use next.
  if (offersRemember) return false
  if (!featureEnabled) return true

  return autoNext !== false
}