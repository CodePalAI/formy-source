// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'incoming-quality-inspection-form-template'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)
const FIELD_COUNT = 34

const fieldById = (fields, id) => fields.find(field => field.id === id)

describe('incoming goods quality inspection record', () => {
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
      expect(['text', 'date', 'email', 'number', 'select', 'files', 'signature']).toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.hidden).not.toBe(true)
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
      expect(field.id.startsWith('incoming-')).toBe(true)
      if (field.type === 'select') {
        const options = field.select.options
        expect(options.length).toBeGreaterThanOrEqual(2)
        expect(new Set(options.map(option => option.id)).size).toBe(options.length)
        for (const option of options) expect(option.name).toMatch(/[\u0590-\u05ff]/)
      }
    }

    // The observed value and the documented criterion are two separate required
    // fields. Merging them would make the recorded decision unauditable.
    const measured = fieldById(fields, 'incoming-measured-result')
    const criterion = fieldById(fields, 'incoming-acceptance-criterion')
    expect(measured.required).toBe(true)
    expect(criterion.required).toBe(true)
    expect(measured.multi_lines).toBe(true)
    expect(criterion.multi_lines).toBe(true)
    expect(measured.help).not.toEqual(criterion.help)

    // A check can legitimately end unassessed, and the disposition stays a
    // separate authorized decision instead of a consequence of the outcome.
    expect(fieldById(fields, 'incoming-check-outcome').select.options.map(option => option.id))
      .toEqual(['pass', 'fail', 'not-assessed'])
    expect(fieldById(fields, 'incoming-disposition').select.options.map(option => option.id))
      .toEqual(['accept', 'hold-pending-review', 'reject-pending-authorized-review'])
    expect(fieldById(fields, 'incoming-disposition').required).toBe(true)
    expect(fieldById(fields, 'incoming-disposition-authorized-by').required).toBe(true)

    // A retest opens a linked new record; the failed record is never rewritten.
    expect(fieldById(fields, 'incoming-record-type').select.options.map(option => option.id))
      .toEqual(['initial-inspection', 'retest'])
    expect(fieldById(fields, 'incoming-linked-record-reference').required).toBe(false)
    expect(base.structure.re_fillable).toBe(true)

    // Quantities cannot go negative and no date silently prefills today.
    for (const id of ['incoming-received-quantity', 'incoming-inspected-quantity', 'incoming-nonconforming-quantity']) {
      expect(fieldById(fields, id).min_value).toBe(0)
    }
    expect(fields.filter(field => field.type === 'date').every(field => !field.prefill_today)).toBe(true)

    // A free, unsigned, upload-free path must remain usable end to end.
    expect(fieldById(fields, 'incoming-inspector-signature').required).toBe(false)
    expect(fields.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
    expect(fields.filter(field => field.required).length).toBeLessThan(FIELD_COUNT)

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
      expect(result.types).toEqual(['inspection_forms', 'report_forms'])
      expect(result.industries).toEqual(['manufacturing_forms'])
      expect(result.related_templates).toContain('warehouse-inventory-check-in-form-template')
      expect(result.description).toContain('QC-DEMO-119')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('records inspection evidence rather than repeating a receipt or count template', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const ids = localized.structure.properties.map(field => field.id)

    // Warehouse check-in already owns barcode scanning and receiving condition.
    // This template must not become a second copy of that job.
    for (const receivingOnlyField of ['barcode', 'scan', 'shelf', 'putaway']) {
      expect(ids.some(id => id.includes(receivingOnlyField))).toBe(false)
    }
    // The fields that make it an inspection record are all present.
    for (const id of ['incoming-specification-reference', 'incoming-check-description', 'incoming-check-method', 'incoming-criterion-source']) {
      expect(fieldById(localized.structure.properties, id)).toBeDefined()
    }

    // Stored evidence must never be presented as a released or accepted lot.
    expect(localized.structure.submitted_text).toContain('אינה שחרור מלאי')
    expect(localized.structure.submitted_text).not.toMatch(/שוחרר|אושר לשימוש|התקבל בהצלחה/)
    expect(localized.structure.description).toContain('אינה שחרור החומר')

    // The declared limits stay on the page instead of implying a certification.
    expect(localized.description).toContain('אינו משחרר מלאי אוטומטית')
    expect(localized.description).toContain('ממליץ על תוכנית דגימה סטטיסטית')
    // ISO/IATF/AS are named only to deny qualification, never to claim it, and
    // every promise verb must stay negated rather than merely mentioned.
    expect(localized.description).toContain('אינו מהווה הסמכה לפי ISO 9001')
    expect(localized.description).toContain('אינו מבטיח עמידה ברגולציה')
    expect(localized.description).not.toMatch(/(?<!אינו |אינה |ואינו |ואינה )מבטיח/)
    expect(localized.description).not.toMatch(/(?<!אינו |אינה |ואינו |ואינה )מוסמך לפי|תקן מאושר על ידינו|עומד בתקן/)

    // Public sample content must warn against regulated or export-controlled files.
    expect(fieldById(localized.structure.properties, 'incoming-evidence-photo').help).toContain('בקרת ייצוא')

    // SEO copy stays truthful and inside the audited desktop SERP budget.
    expect(localized.seo_description).toContain('קריטריון הקבלה')
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)
    expect(localized.seo_title.length).toBeLessThanOrEqual(60)

    // Neighbours with a different job are linked, not duplicated.
    expect(localized.description).toContain('/templates/warehouse-inventory-check-in-form-template')
    expect(localized.description).toContain('/templates/purchase-order-form-template')
    expect(localized.description).toContain('/templates/equipment-maintenance-service-log-form-template')
  })
})
