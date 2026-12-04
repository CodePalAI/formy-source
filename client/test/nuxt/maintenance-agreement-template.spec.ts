// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'maintenance-agreement-form-template'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)

describe('prospective recurring maintenance agreement starter', () => {
  it.each(['original', 'absent', 'reordered'])('preserves visible terms and stable response fields with %s properties', (source) => {
    const properties = source === 'absent' ? undefined
      : source === 'reordered' ? [...base.structure.properties].reverse()
        : base.structure.properties
    const localized = localizeTemplateForLocale({
      ...base, structure: { ...base.structure, properties },
    }, 'he')
    const fields = localized.structure.properties
    expect(fields).toHaveLength(17)
    expect(new Set(fields.map(field => field.id)).size).toBe(17)
    expect(fields.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
    expect(fields).toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
    expect(fields.slice(0, 6).every(field => field.type === 'nf-text' && field.content.includes('<h2>'))).toBe(true)
    expect(fields.slice(6).every(field => field.type !== 'nf-text')).toBe(true)
    for (const field of fields) {
      expect(['nf-text', 'text', 'email', 'phone_number', 'date', 'checkbox', 'select']).toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.hidden).not.toBe(true)
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
    }
    expect(fields.find(field => field.type === 'select').select.options.map(option => option.id))
      .toEqual(['accept', 'changes-requested', 'decline'])
    expect(localized.structure.submitted_text).toContain('אינן הסכמה')
    expect(localized.structure.re_fillable).toBe(false)
    // A new copy must not keep a respondent's draft in the browser: one shared
    // machine would otherwise restore one customer's answers for the next one.
    expect(localized.structure.auto_save).toBe(false)
    expect(localized.structure.enable_partial_submissions).toBe(false)
    expect(localizeTemplateForLocale(localized, 'he').structure.properties)
      .toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
  })

  it.each(['api', 'missing-properties', 'fallback'])('uses the complete actual detail query through %s', async (source) => {
    if (source === 'fallback') api.get.mockRejectedValue({ statusCode: 404 })
    else api.get.mockResolvedValue({ ...base, structure: source === 'missing-properties' ? {} : base.structure })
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
      expect(result.structure.properties).toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
      expect(result.description).toContain('DEMO-A')
      expect(result.description).toContain('JSON')
      expect(result.types).toEqual(['maintenance_forms', 'consent_forms'])
      expect(result.industries).toEqual(['services_forms'])
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('does not rewrite a saved customer agreement or its authored terms', () => {
    const saved = {
      ...base, creator_id: 9123,
      structure: { ...base.structure, properties: [{ id: 'customer-owned-term', type: 'nf-text', content: '<p>תנאי לקוח שמורים</p>' }] },
    }
    expect(localizeTemplateForLocale(saved, 'he').structure).toEqual(saved.structure)
  })
})
