import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  classifyFormSaveFailure,
  getFormSavePreflightIssues,
  isTechnicalFormSaveMessage,
  normalizeFormSaveErrors,
  repairNonEditableFormSaveField,
} from '../../lib/forms/form-save-errors'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * `FormPropertiesRule` (api/app/Rules/FormPropertiesRule.php) reports form-save
 * problems under `properties.{index}` / `properties.{index}.{path}` keys plus a
 * generic umbrella message on the bare `properties` key. The editor's error
 * modal used to render `Object.values(errors).map(err => err[0])`, which threw
 * away both the field attribution and every message after the first — a user
 * with three broken fields saw three unattributable sentences.
 *
 * These tests pin the grouping contract the modal depends on.
 */
describe('normalizeFormSaveErrors', () => {
  const properties = [
    { id: 'aaa', name: 'שם מלא', type: 'text' },
    { id: 'bbb', name: 'טלפון', type: 'phone_number' },
    { id: 'ccc', name: 'קובץ', type: 'files' },
  ]

  it('groups every message of a field under one navigable entry', () => {
    const summary = normalizeFormSaveErrors(
      {
        message: 'הנתונים שנשלחו אינם תקינים.',
        errors: {
          'properties.1.name': ['השדה שם הוא שדה חובה.'],
          'properties.1.type': ['השדה סוג אינו תקין.'],
        },
      },
      properties,
    )

    expect(summary.fieldGroups).toHaveLength(1)
    expect(summary.fieldCount).toBe(1)

    const [group] = summary.fieldGroups
    expect(group.fieldIndex).toBe(1)
    expect(group.fieldId).toBe('bbb')
    expect(group.fieldName).toBe('טלפון')
    expect(group.fieldType).toBe('phone_number')
    expect(group.canNavigate).toBe(true)
    expect(group.messages).toEqual(['השדה שם הוא שדה חובה.', 'השדה סוג אינו תקין.'])
  })

  it('drops the aggregate umbrella message in both locales', () => {
    const summary = normalizeFormSaveErrors(
      {
        errors: {
          properties: ['מאפייני הטופס אינם תקינים.', 'Invalid form properties.'],
          'properties.0.name': ['השדה שם הוא שדה חובה.'],
        },
      },
      properties,
    )

    expect(summary.generalErrors).toHaveLength(0)
    expect(summary.fieldGroups).toHaveLength(1)
    expect(summary.issueCount).toBe(1)
  })

  it('uses field-level reference errors instead of repeating the generic properties refusal', () => {
    const summary = normalizeFormSaveErrors(
      {
        message: 'השינוי ישאיר חישוב או הפניה לשדה או לעמוד שאינם תקינים. יש לעדכן את הכללים התלויים בהם באותו שינוי.',
        errors: {
          properties: ['השינוי ישאיר חישוב או הפניה לשדה או לעמוד שאינם תקינים. יש לעדכן את הכללים התלויים בהם באותו שינוי.'],
          'properties.0.logic': ['תנאי התצוגה של השדה מפנה לשאלה "מקור", שנמחקה או שסוגה השתנה. עדכנו או הסירו את התנאי.'],
        },
      },
      properties,
    )

    expect(summary.generalErrors).toHaveLength(0)
    expect(summary.fieldGroups).toHaveLength(1)
    expect(summary.fieldGroups[0].targetTab).toBe('logic')
    expect(summary.fallbackMessage).toBeNull()
  })

  it('keeps the generic reference refusal as a fallback when no field detail exists', () => {
    const summary = normalizeFormSaveErrors(
      {
        message: 'The change would leave an invalid calculation or field/page reference. Update its dependent rules in the same change.',
        errors: {
          properties: ['The change would leave an invalid calculation or field/page reference. Update its dependent rules in the same change.'],
        },
      },
      properties,
    )

    expect(summary.generalErrors).toHaveLength(0)
    expect(summary.fieldGroups).toHaveLength(0)
    expect(summary.fallbackMessage).toBe('The change would leave an invalid calculation or field/page reference. Update its dependent rules in the same change.')
  })

  it('preserves Hebrew messages verbatim, including gershayim and ampersands', () => {
    const message = 'הערך "צה"ל & מילואים" אינו נתמך.'
    const summary = normalizeFormSaveErrors(
      { errors: { 'properties.0.options': [message] } },
      properties,
    )

    expect(summary.fieldGroups[0].messages).toEqual([message])
  })

  it('deduplicates identical messages arriving on sibling paths', () => {
    const summary = normalizeFormSaveErrors(
      {
        errors: {
          'properties.0.name': ['השדה שם הוא שדה חובה.'],
          'properties.0.width': ['השדה שם הוא שדה חובה.'],
        },
      },
      properties,
    )

    expect(summary.fieldGroups[0].messages).toEqual(['השדה שם הוא שדה חובה.'])
  })

  it('flags logic errors so the caller can open the logic surface', () => {
    const options = normalizeFormSaveErrors(
      { errors: { 'properties.0.name': ['שגיאה'] } },
      properties,
    )
    expect(options.fieldGroups[0].targetTab).toBe('options')

    const logic = normalizeFormSaveErrors(
      { errors: { 'properties.0.logic.conditions': ['שגיאה'] } },
      properties,
    )
    expect(logic.fieldGroups[0].targetTab).toBe('logic')

    // A logic error anywhere in the group wins over a plain options error.
    const mixed = normalizeFormSaveErrors(
      {
        errors: {
          'properties.0.name': ['שגיאה'],
          'properties.0.logic': ['שגיאת לוגיקה'],
        },
      },
      properties,
    )
    expect(mixed.fieldGroups[0].targetTab).toBe('logic')
  })

  it('returns field groups in form order regardless of key order', () => {
    const summary = normalizeFormSaveErrors(
      {
        errors: {
          'properties.2.name': ['ג'],
          'properties.0.name': ['א'],
          'properties.1.name': ['ב'],
        },
      },
      properties,
    )

    expect(summary.fieldGroups.map(group => group.fieldIndex)).toEqual([0, 1, 2])
  })

  it('degrades safely when the index has no matching field', () => {
    const summary = normalizeFormSaveErrors(
      { errors: { 'properties.9.name': ['שגיאה'] } },
      properties,
    )

    const [group] = summary.fieldGroups
    expect(group.fieldName).toBeNull()
    expect(group.fieldId).toBeNull()
    expect(group.canNavigate).toBe(false)
  })

  it('keeps non-property errors as general groups with a root key', () => {
    const summary = normalizeFormSaveErrors(
      {
        errors: {
          slug: ['הכתובת כבר תפוסה.'],
          'analytics.tracking_id': ['מזהה המעקב אינו תקין.'],
        },
      },
      properties,
    )

    expect(summary.fieldGroups).toHaveLength(0)
    expect(summary.generalErrors.map(error => error.rootKey)).toEqual(['slug', 'analytics'])
    expect(summary.issueCount).toBe(2)
    expect(summary.generalErrors[0].target).toMatchObject({
      surface: 'settings',
      tab: 'seo',
    })

    expect(summary.generalErrors[1].target).toMatchObject({
      surface: 'settings',
      tab: 'analytics',
      fieldName: 'analytics.tracking_id',
    })
  })

  it('provides a recovery destination for every shared form-definition validation field', () => {
    const requestSource = readFileSync(
      resolve(__dirname, '../../../api/app/Service/Forms/FormDefinitionValidator.php'),
      'utf8',
    )
    const rulesSource = requestSource
      .split('public function rules()')[1]
      .split('public function messages()')[0]
    const ruleKeys = Array.from(
      rulesSource.matchAll(/^\s{12}'([^']+)'\s*=>/gm),
      match => match[1],
    )
    const errors = Object.fromEntries(
      ruleKeys.map(key => [key, ['Validation failed.']]),
    )
    const summary = normalizeFormSaveErrors({ errors }, properties)
    const missingTargets = summary.generalErrors
      .filter(error => !error.target)
      .map(error => error.key)

    expect(ruleKeys.length).toBeGreaterThan(50)
    expect(missingTargets).toEqual([])
  })

  it('maps backend paths to the controls that are actually rendered', () => {
      const summary = normalizeFormSaveErrors({
        errors: {
          show_progress_bar: ['Invalid.'],
          'seo_meta.page_thumbnail': ['Invalid.'],
          'pdf_settings.enabled': ['Invalid.'],
          'pdf_settings.attach_to_owner_email': ['Invalid.'],
          'cover_settings.brightness': ['Invalid.'],
          presentation_style: ['Invalid.'],
        },
      }, properties)

      expect(summary.generalErrors.map(error => error.target)).toMatchObject([
        { surface: 'editor', tab: 'design', fieldName: 'show_progress_bar' },
        { surface: 'settings', tab: 'seo', fieldName: 'page_thumbnail' },
        { surface: 'settings', tab: 'submission', fieldName: 'pdf_enabled' },
        { surface: 'settings', tab: 'submission', fieldName: 'pdf_attach_to_emails' },
        { surface: 'editor', tab: 'design', fieldName: 'cover_picture' },
        { surface: 'editor', tab: 'design', fieldName: 'presentation_style_switch' },
      ])
  })

  it('offers a safe automatic repair for values that have no editor control', () => {
    const summary = normalizeFormSaveErrors({
      errors: {
        description: ['Too long.'],
        language: ['Invalid.'],
        font_family: ['Invalid.'],
        layout_rtl: ['Invalid.'],
        uppercase_labels: ['Invalid.'],
        'seo_meta.site_name': ['Too long.'],
        settings: ['Invalid.'],
        translations: ['Invalid.'],
      },
    }, properties)

    expect(summary.generalErrors.every(error => error.target?.surface === 'repair')).toBe(true)
    expect(summary.generalErrors.every(
      error => error.target?.actionLabelKey === 'editor.save_errors.fix_and_retry',
    )).toBe(true)
  })

  it('replaces the known analytics backend error with provider-aware copy metadata', () => {
    const summary = normalizeFormSaveErrors(
      {
        errors: {
          'analytics.tracking_id': [
            'השדה analytics.tracking_id הוא חובה כאשר analytics.provider הוא meta_pixel.',
          ],
        },
      },
      properties,
      {
        analytics: {
          provider: 'meta_pixel',
          tracking_id: null,
        },
      },
    )

    expect(summary.generalErrors[0]).toMatchObject({
      messageKey: 'editor.save_errors.analytics_tracking_required',
      messageParams: {
        providerLabelKey: 'forms.stats.settings.providers.meta_pixel',
      },
    })
  })

  it('falls back to the response message only when nothing else is renderable', () => {
    expect(
      normalizeFormSaveErrors({ message: 'שגיאת שרת.', errors: {} }, properties).fallbackMessage,
    ).toBe('שגיאת שרת.')

    expect(normalizeFormSaveErrors(null, properties).fallbackMessage).toBeNull()

    expect(
      normalizeFormSaveErrors(
        { message: 'שגיאת שרת.', errors: { slug: ['תפוס'] } },
        properties,
      ).fallbackMessage,
    ).toBeNull()
  })

  it('tolerates a missing or malformed properties list', () => {
    expect(() => normalizeFormSaveErrors({ errors: { 'properties.0.name': ['x'] } })).not.toThrow()
    expect(
      normalizeFormSaveErrors({ errors: { 'properties.0.name': ['x'] } }, null).fieldGroups,
    ).toHaveLength(1)
    expect(
      normalizeFormSaveErrors({ errors: { 'properties.0.name': ['x'] } }, ['not-an-object'])
        .fieldGroups[0].canNavigate,
    ).toBe(false)
  })

  it('ignores blank and nullish messages', () => {
    const summary = normalizeFormSaveErrors(
      { errors: { 'properties.0.name': ['   ', null, undefined], slug: [] } },
      properties,
    )

    expect(summary.issueCount).toBe(0)
  })
})

describe('form save preflight', () => {
  it.each([
    ['meta_pixel', 'forms.stats.settings.providers.meta_pixel'],
    ['google_analytics', 'forms.stats.settings.providers.google_analytics'],
    ['gtm', 'forms.stats.settings.providers.gtm'],
  ])('requires a tracking id for %s', (provider, providerLabelKey) => {
    expect(
      getFormSavePreflightIssues({
        custom_domain: 'forms.example.com',
        analytics: { provider, tracking_id: '   ' },
      }),
    ).toEqual([{
      key: 'analytics.tracking_id',
      messageKey: 'editor.save_errors.analytics_tracking_required',
      messageParams: { providerLabelKey },
    }])
  })

  describe('non-editable save field repair', () => {
    it('normalizes legacy values without discarding valid text', () => {
      const form = {
        description: `start${'א'.repeat(2100)}`,
        language: 'retired',
        font_family: ['invalid'],
        layout_rtl: 'sideways',
        uppercase_labels: 'sometimes',
        seo_meta: {
          site_name: `Formy ${'🚀'.repeat(300)}`,
        },
      }

      for (const key of [
        'description',
        'language',
        'font_family',
        'layout_rtl',
        'uppercase_labels',
        'seo_meta.site_name',
        'settings',
        'translations',
      ]) {
        expect(repairNonEditableFormSaveField(form, key)).toBe(true)
      }

      expect(Array.from(form.description)).toHaveLength(2000)
      expect(form.description.startsWith('start')).toBe(true)
      expect(form).toMatchObject({
        language: 'he',
        font_family: null,
        layout_rtl: true,
        uppercase_labels: false,
        settings: {},
        translations: {},
      })
      expect(Array.from(form.seo_meta.site_name)).toHaveLength(255)
      expect(form.seo_meta.site_name.startsWith('Formy ')).toBe(true)
    })

    it('clears malformed hidden text and ignores unknown repairs', () => {
      const form = {
        description: { invalid: true },
        seo_meta: { site_name: ['invalid'] },
      }

      expect(repairNonEditableFormSaveField(form, 'description')).toBe(true)
      expect(repairNonEditableFormSaveField(form, 'seo_meta.site_name')).toBe(true)
      expect(repairNonEditableFormSaveField(form, 'unknown')).toBe(false)
      expect(form).toEqual({
        description: null,
        seo_meta: { site_name: null },
      })
    })
  })

  it('rejects unknown providers and invalid tracking ids before a request is sent', () => {
    expect(
      getFormSavePreflightIssues({
        analytics: { provider: 'retired_provider', tracking_id: 'ABC' },
      })[0],
    ).toMatchObject({
      key: 'analytics.provider',
      messageKey: 'editor.save_errors.analytics_provider_invalid',
    })

    expect(
      getFormSavePreflightIssues({
        analytics: { provider: 'gtm', tracking_id: 'GTM invalid' },
      })[0],
    ).toMatchObject({
      key: 'analytics.tracking_id',
      messageKey: 'editor.save_errors.analytics_tracking_invalid',
    })
  })

  it.each([
    ['meta_pixel', 'abc123'],
    ['meta_pixel', '123456789'],
    ['google_analytics', 'UA-12345-1'],
    ['google_analytics', 'G-ABC_123.XYZ'],
    ['google_analytics', 'G-ABC'],
    ['gtm', 'G-ABC1234'],
    ['gtm', 'GTM-ABCDEFGHIJKLM'],
  ])('asks in the settings tab for %s ids in their own shape, not %s', (provider, trackingId) => {
    expect(
      getFormSavePreflightIssues({
        custom_domain: 'forms.example.com',
        analytics: { provider, tracking_id: trackingId },
      }, { strict: true }),
    ).toEqual([{
      key: 'analytics.tracking_id',
      messageKey: `editor.save_errors.analytics_tracking_format.${provider}`,
      messageParams: { providerLabelKey: `forms.stats.settings.providers.${provider}` },
    }])
  })

  it('allows Google Tag Manager in the settings tab only where the form\'s custom code may run', () => {
    const gtm = { provider: 'gtm', tracking_id: 'GTM-ABC1234' }
    expect(getFormSavePreflightIssues({ analytics: gtm }, { strict: true })).toEqual([{
      key: 'analytics.provider',
      messageKey: 'editor.save_errors.analytics_gtm_custom_domain_only',
      messageParams: {},
    }])
    expect(getFormSavePreflightIssues({ custom_domain: 'forms.example.com', analytics: gtm }, { strict: true })).toEqual([])
    expect(getFormSavePreflightIssues({ analytics: gtm }, { strict: true, selfHostedCustomCode: true })).toEqual([])
  })

  it('does not stop a save over a setting stored before the stricter rules', () => {
    expect(getFormSavePreflightIssues({ analytics: { provider: 'gtm', tracking_id: 'GTM-ABC1234' } })).toEqual([])
    expect(getFormSavePreflightIssues({ analytics: { provider: 'google_analytics', tracking_id: 'UA-12345-1' } })).toEqual([])
    expect(getFormSavePreflightIssues({ analytics: { provider: 'meta_pixel', tracking_id: '12345' } })).toEqual([])
  })

  it('allows empty analytics and valid provider configurations', () => {
    expect(getFormSavePreflightIssues({ analytics: null })).toEqual([])
    expect(
      getFormSavePreflightIssues({
        analytics: { provider: null, tracking_id: null },
      }),
    ).toEqual([])
    expect(
      getFormSavePreflightIssues({
        analytics: { provider: 'google_analytics', tracking_id: 'G-ABC123' },
      }),
    ).toEqual([])
    expect(getFormSavePreflightIssues({ analytics: { provider: 'meta_pixel', tracking_id: '1234567890123456' } })).toEqual([])
    expect(getFormSavePreflightIssues({ analytics: { provider: 'google_analytics', tracking_id: ' g-abc123 ' } }, { strict: true })).toEqual([])
  })
})

describe('form save failure classification', () => {
  it.each([
    [undefined, false, 'offline', true],
    [new Error('Network error'), true, 'network', true],
    [{ status: 403 }, true, 'permission', false],
    [{ statusCode: 404 }, true, 'form_missing', false],
    [{ status: 409 }, true, 'conflict', false],
    [{ status: 412 }, true, 'conflict', false],
    [{ status: 428 }, true, 'conflict', false],
    [{ status: 413 }, true, 'payload_too_large', false],
    [{ status: 429 }, true, 'rate_limited', true],
    [{ status: 503 }, true, 'server', true],
  ])('classifies %# without exposing the raw error', (error, isOnline, kind, canRetry) => {
    expect(classifyFormSaveFailure(error, { isOnline })).toMatchObject({
      kind,
      canRetry,
    })
  })

  it('recognizes unresolved workspace hydration separately from a network failure', () => {
    expect(classifyFormSaveFailure(new Error('workspace_unresolved'))).toMatchObject({
      kind: 'workspace',
      messageKey: 'editor.save_errors.failure_workspace',
    })
  })
})

describe('technical save message filtering', () => {
  it.each([
    'השדה analytics.tracking_id הוא חובה כאשר analytics.provider הוא meta_pixel.',
    'The seo_meta.page_thumbnail format is invalid.',
    'SQLSTATE[23000]: Integrity constraint violation',
  ])('flags technical message: %s', (message) => {
    expect(isTechnicalFormSaveMessage(message)).toBe(true)
  })

  it('keeps user-facing validation guidance', () => {
    expect(
      isTechnicalFormSaveMessage('הכתובת הזו כבר בשימוש. בחרו כתובת אחרת.'),
    ).toBe(false)
  })
})

describe('save-error modal locale coverage', () => {
  const keys = [
    'title_generic',
    'title_fields',
    'title_issues',
    'intro',
    'untitled_field',
    'edit_field',
    'edit_field_aria',
    'general_fallback',
    'preflight_failed',
    'technical_issue',
    'retry',
    'fix_and_retry',
    'back_to_forms',
    'group_properties',
    'group_general',
    'group_design',
    'group_submission',
    'group_security',
    'group_settings',
    'group_seo_meta',
    'group_analytics',
    'group_pdf_settings',
    'group_slug',
    'group_custom_domain',
    'group_custom_code',
    'group_other',
    'open_fields',
    'open_general',
    'open_design',
    'open_submission',
    'open_security',
    'open_seo',
    'open_analytics',
    'open_custom_code',
    'analytics_tracking_required',
    'analytics_tracking_invalid',
    'analytics_provider_invalid',
    'failure_offline',
    'failure_network',
    'failure_timeout',
    'failure_conflict',
    'failure_permission',
    'failure_too_large',
    'failure_rate_limited',
    'failure_server',
    'failure_workspace',
    'failure_form_missing',
    'failure_plan_limit',
    'failure_email_verification',
    'failure_authentication_required',
    'failure_validation_unknown',
    'failure_unknown',
  ]

  it.each(keys)('has a non-empty Hebrew and English string for %s', (key) => {
    const heValue = (he as Record<string, any>).editor.save_errors[key]
    const enValue = (en as Record<string, any>).editor.save_errors[key]

    expect(typeof heValue).toBe('string')
    expect(heValue.trim().length).toBeGreaterThan(0)
    expect(typeof enValue).toBe('string')
    expect(enValue.trim().length).toBeGreaterThan(0)
  })

  it('keeps the Hebrew plural forms aligned with vue-i18n', () => {
    const save = (he as Record<string, any>).editor.save_errors
    expect(save.title_fields.split('|')).toHaveLength(2)
    expect(save.title_issues.split('|')).toHaveLength(2)
  })
})
