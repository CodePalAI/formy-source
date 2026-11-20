// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'freelance-service-agreement-form-template'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)
const FIELD_COUNT = 30

const fieldById = (fields, id) => fields.find(field => field.id === id)

describe('freelance service agreement starter', () => {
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
      expect(['text', 'date', 'email', 'phone_number', 'select', 'number', 'checkbox', 'signature']).toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.hidden).not.toBe(true)
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
      expect(field.id.startsWith('freelance-')).toBe(true)
      if (field.type === 'select') {
        const options = field.select.options
        expect(options.length).toBeGreaterThanOrEqual(3)
        expect(new Set(options.map(option => option.id)).size).toBe(options.length)
        for (const option of options) expect(option.name).toMatch(/[\u0590-\u05ff]/)
      }
    }

    // Money never accepts a negative agreed fee, and no date silently prefills.
    expect(fieldById(fields, 'freelance-fee-amount').min_value).toBe(0)
    expect(fields.filter(field => field.type === 'date').every(field => !field.prefill_today)).toBe(true)

    // The explicit customer decision is the required control; ink is not.
    expect(fieldById(fields, 'freelance-client-decision').required).toBe(true)
    expect(fieldById(fields, 'freelance-client-signature').required).toBe(false)
    expect(fieldById(fields, 'freelance-client-review-ack').type).toBe('checkbox')

    // Scope, exclusions and change handling are what separate this from a quote.
    for (const id of ['freelance-services-scope', 'freelance-deliverables', 'freelance-exclusions', 'freelance-change-process']) {
      expect(fieldById(fields, id).required).toBe(true)
      expect(fieldById(fields, id).multi_lines).toBe(true)
    }

    // Rights are an explicit owner choice, never a silent default.
    const rights = fieldById(fields, 'freelance-ip-arrangement')
    expect(rights.required).toBe(true)
    expect(rights.select.options.map(option => option.id)).toContain('to-be-reviewed')

    expect(fieldById(fields, 'freelance-provider-email').type).toBe('email')
    expect(fieldById(fields, 'freelance-client-email').type).toBe('email')

    const repeated = localizeTemplateForLocale(localized, 'he').structure.properties
    expect(repeated).toHaveLength(FIELD_COUNT)
    expect(repeated).toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
    expect(localized.structure.submitted_text).toContain('אינה חתימה')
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
      expect(result.types).toEqual(['legal_forms'])
      expect(result.industries).toEqual(['services_forms'])
      expect(result.related_templates).toContain('employment-agreement-form-template')
      expect(result.description).toContain('DEMO-27')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('stays a distinct job from employment, quoting and internal contract intake', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const ids = localized.structure.properties.map(field => field.id)

    // Employment-only concepts must not leak into a provider/client engagement.
    for (const employmentField of ['salary', 'pension', 'vacation', 'employee', 'probation']) {
      expect(ids.some(id => id.includes(employmentField))).toBe(false)
    }

    // The page must set expectations honestly rather than promise legal certainty.
    expect(localized.description).toContain('אינה מפיקה חשבוניות')
    expect(localized.description).toContain('ולא ייעוץ משפטי')
    expect(localized.structure.description).toContain('אינו ייעוץ משפטי')
    expect(localized.description).not.toMatch(/מבטיח|ערובה|אכיפות מובטחת/)
    expect(localized.seo_description).toContain('אינה ייעוץ משפטי')
    // The snippet must also stay inside the desktop SERP budget it is audited against.
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)

    // The distinction is stated on the page and the neighbours are linked, not duplicated.
    expect(localized.description).toContain('/templates/employment-agreement-form-template')
    expect(localized.description).toContain('/templates/price-quote-form-template')
    expect(localized.description).toContain('/templates/contract-proposal-submission-form-template')
  })
})
