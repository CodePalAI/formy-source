import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import {
  SUBMISSION_RETENTION_DEFAULT,
  applySubmissionRetentionShortcut,
  formCollectsSignatures,
  setSubmissionRetentionEnabled,
  submissionRetentionShortcuts,
  submissionRetentionStatusLabel,
  submissionRetentionUnits,
  syncSubmissionRetentionEnabled,
} from '../../lib/forms/submissionRetention.js'

const t = (key: string) => key

describe('submissionRetentionUnits', () => {
  it('exposes the four units the API accepts', () => {
    expect(submissionRetentionUnits(t).map((unit) => unit.value)).toEqual([
      'day',
      'week',
      'month',
      'year',
    ])
  })

  it('localizes unit names instead of hardcoding English', () => {
    expect(submissionRetentionUnits(t)[0].name).toBe(
      'editor.form_settings.submission.retention_unit_day',
    )
  })
})

describe('submissionRetentionShortcuts', () => {
  it('offers a week, a month, half a year and a year', () => {
    expect(
      submissionRetentionShortcuts(t).map(({ value, unit }) => [value, unit]),
    ).toEqual([
      [1, 'week'],
      [1, 'month'],
      [6, 'month'],
      [1, 'year'],
    ])
  })

  it('localizes shortcut labels', () => {
    expect(submissionRetentionShortcuts(t)[2].label).toBe(
      'editor.form_settings.submission.retention_shortcut_month_6',
    )
  })
})

describe('setSubmissionRetentionEnabled', () => {
  it('clears both halves when disabled so purging really stops', () => {
    const form = { submission_retention_value: 30, submission_retention_unit: 'day' }
    setSubmissionRetentionEnabled(form, false)

    expect(form.submission_retention_value).toBeNull()
    expect(form.submission_retention_unit).toBeNull()
  })

  it('leaves an existing window untouched when enabled', () => {
    const form = { submission_retention_value: 6, submission_retention_unit: 'month' }
    setSubmissionRetentionEnabled(form, true)

    expect(form.submission_retention_value).toBe(6)
    expect(form.submission_retention_unit).toBe('month')
  })
})

describe('syncSubmissionRetentionEnabled', () => {
  it('is on when both halves are set', () => {
    expect(syncSubmissionRetentionEnabled(false, 30, 'day')).toBe(true)
  })

  it('is off when both halves are empty', () => {
    expect(syncSubmissionRetentionEnabled(true, null, null)).toBe(false)
  })

  it('keeps the panel open mid-edit when only the number is cleared', () => {
    expect(syncSubmissionRetentionEnabled(true, null, 'day')).toBe(true)
  })
})

describe('applySubmissionRetentionShortcut', () => {
  it('writes both halves at once', () => {
    const form = { submission_retention_value: null, submission_retention_unit: null }
    applySubmissionRetentionShortcut(form, { value: 6, unit: 'month' })

    expect(form.submission_retention_value).toBe(6)
    expect(form.submission_retention_unit).toBe('month')
  })
})

describe('enabling retention', () => {
  it('seeds a window so the toggle does not silently revert on save', () => {
    // Regression: enabling used to write nothing. Both halves stayed null, the
    // API accepted that as "retention off", and the toggle came back off on the
    // next load — with the panel having looked enabled the whole time.
    const form = { submission_retention_value: null, submission_retention_unit: null }

    setSubmissionRetentionEnabled(form, true)

    expect(form.submission_retention_value).toBe(SUBMISSION_RETENTION_DEFAULT.value)
    expect(form.submission_retention_unit).toBe(SUBMISSION_RETENTION_DEFAULT.unit)
    expect(syncSubmissionRetentionEnabled(false, form.submission_retention_value, form.submission_retention_unit)).toBe(true)
  })

  it('defaults to the longest preset so enabling cannot purge existing responses', () => {
    // Enabling must not, by itself, put anything inside the window.
    expect(SUBMISSION_RETENTION_DEFAULT).toEqual({ value: 1, unit: 'year' })
  })

  it('keeps a window the owner already chose', () => {
    const form = { submission_retention_value: 30, submission_retention_unit: 'day' }

    setSubmissionRetentionEnabled(form, true)

    expect(form.submission_retention_value).toBe(30)
    expect(form.submission_retention_unit).toBe('day')
  })
})

describe('formCollectsSignatures', () => {
  it('detects a signature field so the exemption notice can be shown', () => {
    expect(
      formCollectsSignatures({ properties: [{ type: 'text' }, { type: 'signature' }] }),
    ).toBe(true)
  })

  it('is false for a form without signatures', () => {
    expect(formCollectsSignatures({ properties: [{ type: 'text' }] })).toBe(false)
  })

  it('tolerates a form that has no properties yet', () => {
    expect(formCollectsSignatures({})).toBe(false)
    expect(formCollectsSignatures(null)).toBe(false)
  })
})

describe('submissionRetentionStatusLabel', () => {
  const localeT = (locale: 'he' | 'en') => {
    const i18n = createI18n({ legacy: false, locale, messages: { he, en }, missingWarn: false, fallbackWarn: false })

    return i18n.global.t as (key: string, params?: Record<string, unknown>) => string
  }

  it('reads the default window as one year, not "1 שנים"', () => {
    const t = localeT('he')

    expect(submissionRetentionStatusLabel(t, SUBMISSION_RETENTION_DEFAULT.value, SUBMISSION_RETENTION_DEFAULT.unit))
      .toBe('נמחק אחרי שנה')
    expect(submissionRetentionStatusLabel(t, 1, 'month')).toBe('נמחק אחרי חודש')
    expect(submissionRetentionStatusLabel(t, 1, 'week')).toBe('נמחק אחרי שבוע')
    expect(submissionRetentionStatusLabel(t, 1, 'day')).toBe('נמחק אחרי יום')
  })

  it('puts the number before a plural unit', () => {
    const t = localeT('he')

    expect(submissionRetentionStatusLabel(t, 6, 'month')).toBe('נמחק אחרי 6 חודשים')
    expect(submissionRetentionStatusLabel(t, 2, 'year')).toBe('נמחק אחרי 2 שנים')
    expect(submissionRetentionStatusLabel(t, 30, 'day')).toBe('נמחק אחרי 30 ימים')
    expect(submissionRetentionStatusLabel(t, 3, 'week')).toBe('נמחק אחרי 3 שבועות')
  })

  it('pluralizes a value the number input handed over as a string', () => {
    // vue-i18n only picks a plural form from a numeric count.
    expect(submissionRetentionStatusLabel(localeT('he'), '1', 'year')).toBe('נמחק אחרי שנה')
    expect(submissionRetentionStatusLabel(localeT('he'), '6', 'month')).toBe('נמחק אחרי 6 חודשים')
  })

  it('pluralizes the English copy too', () => {
    const t = localeT('en')

    expect(submissionRetentionStatusLabel(t, 1, 'year')).toBe('Deleted after 1 year')
    expect(submissionRetentionStatusLabel(t, 6, 'month')).toBe('Deleted after 6 months')
  })

  it('names the privacy notice\'s target tab by the label the tab really has', () => {
    for (const locale of ['he', 'en'] as const) {
      const t = localeT(locale)
      const tab = t('editor.settings_modal.submission')

      expect(t('editor.form_settings.privacy.retention_required', { tab })).toContain(`"${tab}"`)
      expect(t('editor.form_settings.privacy.retention_window_set', { tab })).toContain(`"${tab}"`)
    }
    expect(localeT('he')('editor.form_settings.privacy.retention_required', { tab: 'X' }))
      .not.toContain('קבלת תגובות')
  })
})
