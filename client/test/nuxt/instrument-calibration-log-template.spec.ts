// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'instrument-calibration-log-form-template'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)
const FIELD_COUNT = 55

const fieldById = (fields, id) => fields.find(field => field.id === id)
const optionIds = field => (field.select || field.multi_select).options.map(option => option.id)

describe('instrument calibration log', () => {
  it.each(['original', 'absent', 'reordered'])('keeps complete stable fields with %s source properties', (source) => {
    const properties = source === 'absent'
      ? undefined
      : source === 'reordered' ? [...base.structure.properties].reverse() : base.structure.properties
    const localized = localizeTemplateForLocale({
      ...base, structure: { ...base.structure, properties },
    }, 'he')
    const fields = localized.structure.properties

    expect(fields).toHaveLength(FIELD_COUNT)
    expect(fields.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
    expect(new Set(fields.map(field => field.id)).size).toBe(FIELD_COUNT)

    for (const field of fields) {
      expect(['text', 'email', 'select', 'date', 'number', 'files', 'multi_select', 'signature', 'checkbox', 'phone_number', 'nf-text'])
        .toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.hidden).not.toBe(true)
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
      expect(field.id.startsWith('calibration-')).toBe(true)
      if (field.type === 'select' || field.type === 'multi_select') {
        const options = (field.select || field.multi_select).options
        expect(options.length).toBeGreaterThanOrEqual(2)
        expect(new Set(options.map(option => option.id)).size).toBe(options.length)
        for (const option of options) expect(option.name).toMatch(/[\u0590-\u05ff]|pH/)
      }
    }

    // Radio options are driven by their visible label in the real journey, so a
    // repeated label across the form would make that selection ambiguous.
    const radioLabels = fields
      .filter(field => field.type === 'select' && field.without_dropdown)
      .flatMap(field => field.select.options.map(option => option.name))
    expect(new Set(radioLabels).size).toBe(radioLabels.length)

    // A reading nobody can interpret later is worthless: the instrument it came
    // from, the method, the reference, the unit and the judgment are mandatory.
    for (const id of [
      'calibration-asset-id',
      'calibration-location',
      'calibration-date',
      'calibration-technician-name',
      'calibration-procedure-reference',
      'calibration-procedure-owner',
      'calibration-reference-standard',
      'calibration-reference-traceability',
      'calibration-measurement-unit',
      'calibration-expected-value',
      'calibration-observed-value',
      'calibration-result',
      'calibration-result-basis',
      'calibration-instrument-disposition',
    ]) {
      expect(fieldById(fields, id).required).toBe(true)
    }

    // "Not known" stays a first-class recordable answer, and every dependent
    // detail field stays optional so a technician is never pushed into
    // inventing a traceability chain, a tolerance or a due date.
    const unknowns = {
      'calibration-instrument-status': 'status-unknown',
      'calibration-procedure-owner': 'procedure-owner-unknown',
      'calibration-reference-traceability': 'traceability-unknown',
      'calibration-tolerance-defined': 'tolerance-defined-unknown',
      'calibration-followup-required': 'followup-unknown',
      'calibration-next-review-basis': 'next-review-undecided',
    }
    for (const [id, option] of Object.entries(unknowns)) {
      expect(fieldById(fields, id).required).toBe(true)
      expect(optionIds(fieldById(fields, id))).toContain(option)
    }
    expect(optionIds(fieldById(fields, 'calibration-reference-traceability'))).toContain('traceability-none')
    for (const id of [
      'calibration-tolerance-value',
      'calibration-tolerance-note',
      'calibration-deviation-value',
      'calibration-unit-other',
      'calibration-previous-record-id',
      'calibration-post-adjustment-value',
      'calibration-next-review-date',
      'calibration-followup-reference',
      'calibration-reference-valid-until',
      'calibration-additional-readings',
      'calibration-affected-work-note',
    ]) {
      expect(fieldById(fields, id).required).toBe(false)
    }
    expect(fields.filter(field => field.type === 'date').every(field => !field.prefill_today)).toBe(true)

    // A free, unsigned, upload-free path must remain usable end to end.
    expect(fields.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
    expect(fields.filter(field => field.type === 'signature').every(field => field.required === false)).toBe(true)
    expect(fields.filter(field => field.required).length).toBeLessThan(FIELD_COUNT)

    // A tolerance is a magnitude and cannot be negative. A measured value can:
    // temperatures and manually computed deviations legitimately go below zero,
    // so clamping them at zero would silently corrupt a real reading.
    expect(fieldById(fields, 'calibration-tolerance-value').min_value).toBe(0)
    for (const id of ['calibration-expected-value', 'calibration-observed-value', 'calibration-deviation-value', 'calibration-post-adjustment-value']) {
      expect(fieldById(fields, id).min_value).toBeUndefined()
    }

    const repeated = localizeTemplateForLocale(localized, 'he').structure.properties
    expect(repeated).toHaveLength(FIELD_COUNT)
    expect(repeated).toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
    expect(localized.structure.layout_rtl).toBe(true)
    expect(localized.structure.auto_save).toBe(false)
    expect(localized.structure.enable_partial_submissions).toBe(false)
  })

  it.each(['api', 'missing-properties', 'fallback'])('resolves the actual detail query through %s', async (source) => {
    if (source === 'fallback') api.get.mockRejectedValue({ statusCode: 404 })
    else {
      api.get.mockResolvedValue({
        ...base,
        structure: source === 'missing-properties' ? {} : base.structure,
      })
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const Harness = defineComponent({
      setup: () => ({ detail: useTemplates().detail(slug, {
        transform: value => localizeTemplateForLocale(value, 'he'),
      }) }),
      template: '<div />',
    })
    const wrapper = mount(Harness, { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
    try {
      await vi.waitFor(() => expect(wrapper.vm.detail.isSuccess.value).toBe(true))
      const result = wrapper.vm.detail.data.value
      expect(result.slug).toBe(slug)
      expect(result.structure.properties.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
      expect(result.types).toEqual(['tracking_forms', 'inspection_forms'])
      expect(result.industries).toEqual(['manufacturing_forms'])
      expect(result.related_templates).toContain('equipment-maintenance-request-form-template')
      expect(result.description).toContain('CAL-DEMO-703')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('records a measurement and a human judgment, never a certificate', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const fields = localized.structure.properties
    const ids = fields.map(field => field.id)

    // The neighbours own fault reporting and goods receipt. This template starts
    // where both stop: a value measured against an identified reference.
    for (const id of [
      'calibration-reference-standard',
      'calibration-reference-traceability',
      'calibration-measurement-unit',
      'calibration-expected-value',
      'calibration-observed-value',
      'calibration-result',
    ]) {
      expect(fieldById(fields, id)).toBeDefined()
    }
    // Fault reporting, urgency triage and goods receipt belong to the neighbours.
    for (const foreignConcern of ['fault', 'breakdown', 'urgency', 'barcode', 'quantity-received', 'delivery-note', 'supplier-']) {
      expect(ids.some(id => id.includes(foreignConcern))).toBe(false)
    }

    // Excluded by the ticket boundaries: no issued certificate, no accreditation,
    // no computed verdict, no prescribed tolerance and no automatic reminder.
    for (const banned of ['certificate-issued', 'accreditation', 'pass-fail', 'verdict', 'auto-result', 'computed-', 'reminder', 'due-alert', 'recommended-tolerance', 'password', 'price', 'invoice', 'payment']) {
      expect(ids.some(id => id.includes(banned))).toBe(false)
    }
    expect(fields.map(field => field.type)).not.toContain('password')

    // One unit governs all three numeric values, so a record can never compare
    // millimetres against centimetres and look internally consistent.
    const unit = fieldById(fields, 'calibration-measurement-unit')
    expect(unit.required).toBe(true)
    expect(unit.help).toContain('שלושת הערכים המספריים')
    expect(optionIds(unit)).toContain('unit-other')
    expect(fieldById(fields, 'calibration-unit-other').help).toContain('יחידה אחרת')

    // The form records a judgment; it never computes one, never proposes a
    // tolerance and never claims the reading was rounded into range.
    expect(fieldById(fields, 'calibration-result').help).toContain('אינו משווה')
    expect(fieldById(fields, 'calibration-tolerance-defined').help).toContain('אינו מציע ערכי סטייה')
    expect(fieldById(fields, 'calibration-deviation-value').help).toContain('אינו מחשב')
    expect(fieldById(fields, 'calibration-observed-value').help).toContain('אין לעגל אותה')
    expect(fieldById(fields, 'calibration-technician-role').help).toContain('אינו מאמת הסמכה')

    // An out-of-tolerance reading is a first-class outcome, and a retest is a
    // separate dated record that points back rather than overwriting.
    expect(optionIds(fieldById(fields, 'calibration-result'))).toContain('result-out-of-tolerance')
    expect(optionIds(fieldById(fields, 'calibration-record-type'))).toContain('record-retest')
    expect(optionIds(fieldById(fields, 'calibration-instrument-disposition'))).toContain('disposition-quarantine')
    expect(fieldById(fields, 'calibration-previous-record-id').help).toContain('אינו מאחזר')
    expect(fieldById(fields, 'calibration-post-adjustment-value').help).toContain('אינו מוחק את הקריאה המקורית')
    expect(fieldById(fields, 'calibration-affected-work-note').help).toContain('אינו מאתר זאת עבורכם')

    // No due-date automation is promised anywhere it could be assumed.
    expect(fieldById(fields, 'calibration-next-review-date').help).toContain('אינו שולח תזכורת')
    expect(fieldById(fields, 'calibration-reference-valid-until').help).toContain('אינו מתריע')

    // One instrument and one measurement point per record, because there is no
    // supported repeating measurement grid to fake.
    expect(fieldById(fields, 'calibration-additional-readings').help).toContain('אין בו טבלת מדידות חוזרת')

    // The recorder actively confirms what the record is not.
    const acknowledgement = fieldById(fields, 'calibration-record-acknowledgement')
    expect(acknowledgement.type).toBe('checkbox')
    expect(acknowledgement.required).toBe(true)
    expect(acknowledgement.help).toContain('ולא בתעודת כיול')

    // The success screen describes a saved internal record and denies every
    // certification, arithmetic and scheduling claim the ticket rules out.
    const submitted = localized.structure.submitted_text
    expect(submitted).toContain('אינה תעודת כיול')
    expect(submitted).toContain('אינה אישור תקינות')
    expect(submitted).toContain('אינה הסמכה או אקרדיטציה')
    expect(submitted).toContain('אינה חישוב תקין או חורג')
    expect(submitted).toContain('אינה קביעת מועד כיול הבא')
    expect(submitted).not.toMatch(/הכיול אושר|המכשיר תקין|התעודה הופקה|הבדיקה עברה/)
    expect(localized.structure.description).toContain('נרשמת כרשומה חדשה')

    // The declared limits stay on the page rather than only in the success text.
    expect(localized.description).toContain('אינו מנפיק תעודת כיול')
    expect(localized.description).toContain('אינו מחשב הפרש')
    expect(localized.description).toContain('אינו קובע תדירות כיול')
    expect(localized.description).toContain('אינו שולח תזכורת')
    expect(localized.description).toContain('תעופה, רפואה')
    const promiseScope = [localized.description, localized.short_description, localized.structure.submitted_text].join(' ')
    expect(promiseScope).not.toMatch(/(?<!אינו |אינה |ואינו |ואינה |אין בו |אין )מבטיח|מובטח|מאומת|מוסמך על ידי/)
    // The FAQ may quote the claim in its question, but must deny it in the answer.
    for (const marker of ['מנפיק תעודת כיול', 'יזכיר לנו']) {
      const entry = localized.questions.find(question => question.question.includes(marker))
      expect(entry).toBeDefined()
      expect(entry.answer).toMatch(/^לא\./)
    }

    // Plan-gated capabilities are labelled where they are offered.
    expect(fieldById(fields, 'calibration-external-certificate').help).toContain('אינה זמינה במסלול Free')
    expect(fieldById(fields, 'calibration-technician-signature').help).toContain('5 בחודש קלנדרי ב-Free')
    expect(fieldById(fields, 'calibration-technician-signature').help).toContain('אינה תעודת כיול')

    // SEO copy stays truthful and inside the audited desktop SERP budget.
    expect(localized.seo_description).toContain('כיול')
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)
    expect(localized.seo_title.length).toBeLessThanOrEqual(60)

    // Neighbours with a different job are linked, not duplicated.
    for (const neighbour of [
      'equipment-maintenance-request-form-template',
      'warehouse-inventory-check-in-form-template',
    ]) {
      expect(localized.description).toContain(`/templates/${neighbour}`)
    }
  })
})
