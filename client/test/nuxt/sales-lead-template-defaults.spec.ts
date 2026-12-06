// @vitest-environment nuxt
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'
import { buildCreateFormData } from '~/lib/forms/createFlow.js'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'sales-lead-capture-form-template'

beforeAll(() => warmTemplateQueries(slug))

// Stable source identities from the public schema, September 6, 2026.
const rows = [
  ['3531c774-5d02-4794-ad6f-ce11c1607a27', 'nf-text', false],
  ['b16bde93-d993-4fc7-977c-8d6efba46cf9', 'text', true],
  ['3dd42153-7e96-443e-96bf-893c7d28187c', 'text', false],
  ['78ca3628-1929-4a62-b36e-46846b2ee179', 'email', true],
  ['f9be30e7-78ba-481e-b245-09d18c47e474', 'phone_number', false],
  ['4c369010-cde9-464d-8ba6-cbf377d6f128', 'number', false],
  ['f6957373-16f9-43cf-a0d7-ad8a9d01c253', 'select', false],
  ['381dacc5-e63e-4247-ae39-a5e4660e589f', 'text', true],
] as const
const values = ['website', 'referral', 'advertisement', 'other']
const base = {
  slug,
  structure: {
    properties: rows.map(([id, type], index) => ({
      id, type, name: `Source ${id}`, required: index > 0 && index < 7, hidden: false,
      ...(type === 'select' ? {
        without_dropdown: true,
        select: { options: values.map(value => ({ name: value, value })) },
      } : {}),
      ...(index === 7 ? { multi_lines: true } : {}),
    })),
  },
}
const localize = template => localizeTemplateForLocale(template, 'he')
const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []

function expectDefaults(template) {
  expect(template.structure).toMatchObject({ layout_rtl: true, language: 'he' })
  const fields = template.structure.properties
  expect(fields.map(({ id, type, required }) => [id, type, required])).toEqual(rows)
  expect(new Set(fields.map(field => field.id)).size).toBe(8)
  expect(fields.filter(field => field.required).map(field => field.name))
    .toEqual(['שם מלא', 'כתובת אימייל', 'תיאור הצורך'])
  expect(fields[7]).toMatchObject({ type: 'text', multi_lines: true })
  expect(fields[6].select.options).toEqual([
    { name: 'אתר', value: 'website' }, { name: 'המלצה', value: 'referral' },
    { name: 'פרסום ממומן', value: 'advertisement' }, { name: 'אחר', value: 'other' },
  ])
  expect(fields[6].options ?? []).toEqual([])
  for (const field of fields.filter(field => field.type !== 'nf-text')) {
    expect(field.hidden).toBe(false)
    expect(field.prefill ?? null).toBeNull()
    if (!field.required) expect(field.help).toContain('רשות')
  }
  expect(fields[5].help).toContain('אין צורך לנחש או להזין אפס')
  expect(fields.some(field => ['signature', 'checkbox'].includes(field.type))).toBe(false)
}

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
  api.get.mockReset()
})

describe('sales lead future-copy defaults', () => {
  it.each([
    ['original', base],
    ['absent', { slug }],
    ['empty', { slug, structure: { properties: [] } }],
    ['reordered', { ...base, structure: { properties: [...base.structure.properties].reverse() } }],
  ])('retains every field and option with %s source', (_source, template) => {
    const before = JSON.stringify(template)
    expectDefaults(localize(template))
    expect(JSON.stringify(template)).toBe(before)
  })

  it('does not mutate the original source or a saved custom template', () => {
    expect(base.structure.properties.filter(field => field.required)).toHaveLength(6)
    const once = localize(base)
    expect(localize(once)).toEqual(once)
    expect(base.structure.properties.filter(field => field.required)).toHaveLength(6)
    const authored = { ...base, creator_id: 91, from_prod: false }
    expect(localize(authored)).toBe(authored)
  })

  it('explains unknown qualification, owner follow-up and separate consent/integration', () => {
    const template = localize(base)
    expect(template.description).toContain('שלוש שאלות חובה בלבד')
    expect(template.description).toContain('טפסים ותגובות שכבר נשמרו אינם משתנים')
    expect(template.description).toContain('אין בתבנית ניקוד אוטומטי')
    expect(template.description).toContain('הסכמה נפרדת ולא מסומנת מראש')
    expect(template.description).toContain('שירות חיצוני עשוי לגבות תשלום')
    expect(template.description).toContain('/solutions/lead-generation-forms')
    expect(template.description).toContain('/templates/client-inquiry-service-request-form-template')
    expect(template.structure.submitted_text).toContain('זו אינה הזמנה או התחייבות למענה מיידי')
    expect(template.structure.properties[0].content).not.toContain('<h1')
    expect(template.seo_description).toContain('חברה, טלפון, תקציב ומקור פנייה הם רשות')
  })

  it.each([
    ['original', base],
    ['absent', { slug }],
    ['reordered', { ...base, structure: { properties: [...base.structure.properties].reverse() } }],
  ])('carries %s source through actual detail transform and first-save initialization', async (_source, template) => {
    api.get.mockResolvedValue(template)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    clients.push(client)
    const wrapper = mount(defineComponent({
      setup: () => ({ detail: useTemplates().detail(slug, { transform: localize }) }),
      template: '<div />',
    }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
    wrappers.push(wrapper)
    await vi.waitFor(() => expect(wrapper.vm.detail.isSuccess.value).toBe(true))
    const resolved = wrapper.vm.detail.data.value
    expectDefaults(resolved)
    const draft = buildCreateFormData({ structure: resolved.structure, sourceTemplate: slug })
    expect(draft.properties).toEqual(resolved.structure.properties)
    expect(draft.template_source).toEqual({ contract: 'template-origin-v1', slug })
  })
})
