/**
 * Submission retention — editor-side helpers.
 *
 * Retention is opt-in and expressed as a (value, unit) pair. The pair is
 * all-or-nothing: the API rejects one half without the other, so the toggle and
 * the shortcuts here always write both fields or clear both.
 *
 * Unit labels are resolved through i18n rather than hardcoded, because the
 * editor is Hebrew-first and "3 חודשים" has to agree in gender and number with
 * the number beside it.
 */

export const SUBMISSION_RETENTION_UNIT_VALUES = ['day', 'week', 'month', 'year']

/**
 * Options for the unit select, localized.
 *
 * @param {(key: string) => string} t
 */
export function submissionRetentionUnits(t) {
  return SUBMISSION_RETENTION_UNIT_VALUES.map((value) => ({
    value,
    name: t(`editor.form_settings.submission.retention_unit_${value}`),
  }))
}

/**
 * The status line, e.g. "נמחק אחרי שנה" or "נמחק אחרי 3 חודשים".
 *
 * The select's unit names are plurals, so pairing one with the number read
 * "1 שנים" for the default window. Each unit has its own plural message
 * instead, and vue-i18n picks the form only from a numeric count.
 *
 * @param {(key: string, params?: object) => string} t
 * @param {number|string} value
 * @param {string} unit
 */
export function submissionRetentionStatusLabel(t, value, unit) {
  return t('editor.form_settings.submission.retention_status_deletes', {
    period: t(`editor.form_settings.submission.retention_period_${unit}`, { count: Number(value) }),
  })
}

/**
 * Common windows offered as one-click presets.
 *
 * @param {(key: string) => string} t
 */
export function submissionRetentionShortcuts(t) {
  return [
    { key: 'week_1', value: 1, unit: 'week' },
    { key: 'month_1', value: 1, unit: 'month' },
    { key: 'month_6', value: 6, unit: 'month' },
    { key: 'year_1', value: 1, unit: 'year' },
  ].map((shortcut) => ({
    ...shortcut,
    label: t(`editor.form_settings.submission.retention_shortcut_${shortcut.key}`),
  }))
}

/**
 * The window a form starts with when retention is switched on.
 *
 * Deliberately the longest preset. Enabling the toggle must not, by itself,
 * put existing responses inside the purge window — the owner picks a shorter
 * period explicitly, having read the irreversibility warning.
 */
export const SUBMISSION_RETENTION_DEFAULT = { value: 1, unit: 'year' }

/**
 * Enabling seeds the default pair; disabling clears both.
 *
 * Seeding matters because the pair is all-or-nothing server-side: a form saved
 * with the toggle on but both halves empty passes validation as "retention
 * off", so the setting would silently revert on the next load. Clearing on
 * disable is what actually stops the purge — leaving a stale value behind
 * would silently resume purging if the toggle were flipped back.
 */
export function setSubmissionRetentionEnabled(form, enabled) {
  if (enabled) {
    if (!form.submission_retention_value || !form.submission_retention_unit) {
      form.submission_retention_value = SUBMISSION_RETENTION_DEFAULT.value
      form.submission_retention_unit = SUBMISSION_RETENTION_DEFAULT.unit
    }

    return
  }

  form.submission_retention_value = null
  form.submission_retention_unit = null
}

/**
 * Derive the toggle state from the pair.
 *
 * A half-filled pair (mid-edit, e.g. the number cleared but the unit still set)
 * keeps the current state so the panel does not collapse under the user while
 * they are typing.
 */
export function syncSubmissionRetentionEnabled(currentState, value, unit) {
  if (value && unit) {
    return true
  }

  if (value == null && unit == null) {
    return false
  }

  return currentState
}

export function applySubmissionRetentionShortcut(form, shortcut) {
  form.submission_retention_value = shortcut.value
  form.submission_retention_unit = shortcut.unit
}

/**
 * Whether the form collects signatures, which changes what retention means for
 * it: signed submissions are never purged automatically, and the UI has to say
 * so rather than let an owner believe a 30-day window applies to everything.
 */
export function formCollectsSignatures(form) {
  return (form?.properties ?? []).some((property) => property?.type === 'signature')
}
