// @vitest-environment nuxt
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import templatePageFallbacks, { localCatalogRecords, localizeTemplateForLocale, ownTemplateContentHe, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'employment-agreement-form-template'

beforeAll(() => warmTemplateQueries(slug))

const fallback = templatePageFallbacks[slug]
const catalog = ownTemplateContentHe[slug]
const apiTemplate = localCatalogRecords().find(template => template.slug === slug)
const expectedFields = fallback.structure.properties
const localize = template => localizeTemplateForLocale(template, 'he')
const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []

function expectCompleteStructure(structure) {
  expect(structure).toMatchObject({
    title: 'הסכם עבודה אישי',
    language: 'he',
    layout_rtl: true,
    re_fillable: false,
    use_captcha: false,
  })
  expect(structure.properties).toHaveLength(38)
  expect(structure.properties.map(field => field.id)).toEqual(expectedFields.map(field => field.id))
  expect(new Set(structure.properties.map(field => field.id)).size).toBe(38)
  expectedFields.forEach((expected, index) => {
    // The translated declaration owns its prose; the curated schema owns all
    // field identities, types, flags, navigation controls and option values.
    const { content, ...schema } = expected
    expect(structure.properties[index], expected.id).toMatchObject(schema)
    if (content) expect(structure.properties[index].content).toBeTruthy()
  })
}

function mountDetail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  const wrapper = mount(defineComponent({
    setup() {
      return { detail: useTemplates().detail(slug, { transform: localize }) }
    },
    template: '<div />',
  }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
  wrappers.push(wrapper)
  clients.push(client)
  return wrapper.vm.detail
}

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
  api.get.mockReset()
})

describe('employment agreement localized field integrity', () => {
  it('uses the same complete curated schema in the API export and page fallback', () => {
    expect(apiTemplate.structure).toEqual(fallback.structure)
    expect(expectedFields).toHaveLength(38)
  })

  it.each([
    ['API local catalog', apiTemplate],
    ['page fallback', fallback],
  ])('retains every field and its schema through the %s localizer', (_source, template) => {
    const before = JSON.stringify(template)
    expectCompleteStructure(localize(template).structure)
    expect(JSON.stringify(template)).toBe(before)
  })

  it('keeps the employer name on the required text input, not the preceding section', () => {
    const fields = localize(fallback).structure.properties
    expect(fields.find(field => field.name === 'שם המעסיק או החברה')).toMatchObject({
      id: 'employment-agreement-employer-name', type: 'text', required: true,
    })
    expect(fields.find(field => field.id === 'employment-agreement-employer-section')).toMatchObject({
      name: 'פרטי המעסיק', type: 'nf-text',
    })
  })

  it('retains the required signature and its required date as the final two fields', () => {
    expect(localize(fallback).structure.properties.slice(-2)).toMatchObject([
      { id: 'employment-agreement-signature', name: 'חתימת העובד או העובדת', type: 'signature', required: true },
      { id: 'employment-agreement-signature-date', name: 'תאריך חתימה', type: 'date', required: true, with_time: false },
    ])
  })

  it('retains all four page breaks and both navigation labels', () => {
    const pageBreaks = localize(fallback).structure.properties.filter(field => field.type === 'nf-page-break')
    expect(pageBreaks).toHaveLength(4)
    expect(pageBreaks).toMatchObject(expectedFields.filter(field => field.type === 'nf-page-break'))
  })

  it.each(['type', 'rest-day', 'pay-date'])('retains the %s select type and complete stable option IDs', (suffix) => {
    const id = `employment-agreement-${suffix}`
    const expected = expectedFields.find(field => field.id === id)
    const field = localize(fallback).structure.properties.find(field => field.id === id)
    expect(field).toMatchObject({ type: 'select', select: expected.select })
    expect(field.select.options).toEqual(expected.select.options)
    expect(field.options ?? []).toEqual([])
  })

  it.each([
    ['absent structure', { slug }],
    ['absent field list', { slug, structure: { title: 'Legacy agreement' } }],
    ['empty field list', { slug, structure: { properties: [] } }],
    ['unrelated legacy field IDs', {
      slug,
      structure: { properties: [{ id: 'legacy-name', type: 'text', name: 'Name', required: false }] },
    }],
    ['reordered curated fields', {
      ...fallback,
      structure: { ...fallback.structure, properties: [...expectedFields].reverse() },
    }],
  ])('is complete and typed with %s', (_source, template) => {
    expectCompleteStructure(localize(template).structure)
  })

  it('preserves the current translated prose and legal caveat without relying on base copy', () => {
    const localized = localize({ slug })
    for (const key of ['name', 'description', 'short_description', 'seo_title', 'seo_description', 'questions']) {
      expect(localized[key]).toEqual(catalog[key])
    }
    for (const key of ['description', 'submit_button_text', 're_fill_button_text', 'submitted_text']) {
      expect(localized.structure[key]).toBe(catalog.structure[key])
    }
    expect(localized.structure.description).toContain('מומלץ לעבור על כל הסעיפים')
    expect(localized.structure.properties.find(field => field.name === 'הצהרה ואישור').content).toBe(
      '<h2>ה. הצהרה ואישור</h2><p>החתימה על ההסכם מאשרת שתנאיו נקראו, הובנו ומוסכמים. ההסכם כפוף להוראות הדין, להסכמים קיבוציים ולצווי הרחבה החלים על ההעסקה.</p><p>אין באמור בהסכם זה כדי לגרוע מכל זכות המוקנית לעובד או לעובדת מכוח כל דין, צו הרחבה, הסכם קיבוצי, חוזה עבודה או חוזה אחר הנוגע לתנאי העבודה.</p>',
    )
  })

  it('does not drop or remap fields when localizing a previously localized template', () => {
    const once = localize(fallback)
    const twice = localize(once)
    expectCompleteStructure(twice.structure)
    expect(twice).toEqual(once)
  })

  it.each(['API response', '404 fallback'])('keeps field integrity through the real detail-query transform for %s', async (source) => {
    if (source === 'API response') api.get.mockResolvedValue(apiTemplate)
    else api.get.mockRejectedValue({ statusCode: 404 })
    const detail = mountDetail()
    await vi.waitFor(() => expect(detail.isSuccess.value).toBe(true))
    expect(api.get).toHaveBeenCalledWith(slug, {})
    expectCompleteStructure(detail.data.value.structure)
  })
})
