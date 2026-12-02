// @vitest-environment nuxt
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { localizeTemplateForLocale, getLocalTemplates, ownTemplateContentHe, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'
import { buildCreateFormData } from '~/lib/forms/createFlow.js'
import { buildTemplateSitemapEntries } from '~/lib/templates/template-sitemap-entries.js'

const api = vi.hoisted(() => ({ get: vi.fn(), list: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))
const slug = 'purchase-order-form-template'

beforeAll(() => warmTemplateQueries(slug, { cards: true }))

// Original public starter identities, captured September 6, 2026.
const originalRows = [
  ['ff009324-91b1-41bf-a6fb-85f0bf157fb6', 'nf-text', false],
  ['da19a0a7-3199-4bff-9cbf-dff6b9ee6bd7', 'text', true],
  ['5583a68d-abe9-47be-92cf-7fe5fbf03cc9', 'text', true],
  ['ad646a0a-1313-4199-97fa-1610692a4ef3', 'text', true],
  ['5567485d-256f-4fe9-a2fa-fbd16f292a51', 'number', true],
  ['8d76005d-1a95-4d75-af46-5eab8c92149d', 'number', true],
  ['15ae9e73-9d76-45c2-8882-b018cae114cc', 'number', true],
  ['b8ed24b3-c8f0-4dfc-80cf-24a81d01932e', 'text', false],
] as const
const addedRows = [
  ['purchase-order-date', 'date', true],
  ['purchase-order-buyer-company', 'text', true],
  ['purchase-order-buyer-contact', 'text', false],
  ['purchase-order-buyer-email', 'email', true],
  ['purchase-order-supplier-contact', 'text', false],
  ['purchase-order-supplier-email', 'email', true],
  ['purchase-order-unit', 'text', true],
  ['purchase-order-currency', 'text', true],
  ['purchase-order-total-basis', 'text', true],
  ['purchase-order-delivery-date', 'date', false],
  ['purchase-order-delivery-instructions', 'text', true],
  ['purchase-order-payment-terms', 'text', true],
] as const
// Quantity times unit price, a calculated field (SEO plan item #12): the
// total stays typed by hand because it may include tax, delivery or a discount.
const lineAmount = {
  id: 'purchase-order-line-amount',
  type: 'computed',
  mode: 'number',
  formula: `ROUND({${originalRows[4][0]}} * {${originalRows[5][0]}}, 2)`,
}
const base = {
  slug, creator_id: null, image_url: '/original-image.jpg',
  types: ['purchase_order_forms', 'payment_forms', 'request_forms'],
  industries: ['business_forms'],
  related_templates: ['wire-transfer-request-form-template'],
  structure: {
    properties: originalRows.map(([id, type, required]) => ({
      id, type, required, name: `Source ${id}`, hidden: false,
    })),
  },
}
const localize = template => localizeTemplateForLocale(template, 'he')
const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []

function expectDefaults(template) {
  expect(template.structure).toMatchObject({
    language: 'he', layout_rtl: true, re_fillable: false, use_captcha: false,
    auto_save: false, enable_partial_submissions: false, save_for_later: false,
  })
  const fields = template.structure.properties
  expect(fields).toHaveLength(21)
  expect(new Set(fields.map(field => field.id)).size).toBe(21)
  for (const [id, type, required] of [...originalRows, ...addedRows]) {
    expect(fields.find(field => field.id === id)).toMatchObject({ id, type, required })
  }
  const lineIndex = fields.findIndex(field => field.id === lineAmount.id)
  expect(fields[lineIndex]).toMatchObject(lineAmount)
  expect(fields[lineIndex + 1].id).toBe(originalRows[6][0])
  expect(fields.filter(field => field.required)).toHaveLength(15)
  for (const field of fields.filter(field => field.type !== 'nf-text')) {
    expect(field.hidden).toBe(false)
    expect(field.prefill ?? null).toBeNull()
    expect(field.type).not.toBe('signature')
    expect(field.type).not.toBe('files')
  }
  expect(fields.find(field => field.id === originalRows[4][0]).min_value).toBe(0.001)
  expect(fields.find(field => field.id === originalRows[5][0]).min_value).toBe(0)
  expect(fields.find(field => field.id === originalRows[6][0]).min_value).toBe(0)
  expect(fields.find(field => field.id === originalRows[6][0]).help).toContain('מזינים אותו ידנית')
  expect(fields.filter(field => field.type === 'date').every(field => field.prefill_today === false)).toBe(true)
}

function expectMetadata(template) {
  expect(template.types).toEqual(['purchase_order_forms', 'request_forms'])
  expect(template.industries).toEqual(['business_forms'])
  expect(template.related_templates).toEqual([
    'vendor-registration-form-template', 'product-inquiry-and-quote-request-form-template', 'price-quote-form-template',
  ])
  expect(template.image_url).toBe('/original-image.jpg')
}

async function resolve(template, list = false, transform = localize) {
  api.get.mockResolvedValue(template)
  api.list.mockResolvedValue([template])
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  clients.push(client)
  const wrapper = mount(defineComponent({
    setup: () => ({ result: list ? useTemplates().list() : useTemplates().detail(template.slug, { transform }) }),
    template: '<div />',
  }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
  wrappers.push(wrapper)
  await vi.waitFor(() => expect(wrapper.vm.result.isSuccess.value).toBe(true))
  return wrapper.vm.result.data.value
}

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
  vi.clearAllMocks()
})

describe('purchase-order future-copy defaults', () => {
  it.each([
    ['original eight rows', base],
    ['absent fields', { slug }],
    ['empty fields', { slug, structure: { properties: [] } }],
    ['reordered fields', { ...base, structure: { properties: [...base.structure.properties].reverse() } }],
  ])('keeps original identity and adds only explicit new questions with %s', (_label, template) => {
    const before = JSON.stringify(template)
    const once = localize(template)
    expectDefaults(once)
    expect(JSON.stringify(template)).toBe(before)
    // A second merge materializes empty choice collections even on non-choice fields.
    expect(localize(once)).toEqual({
      ...once,
      structure: {
        ...once.structure,
        properties: once.structure.properties.map(field => ({ rows: [], columns: [], options: [], ...field })),
      },
    })
  })

  it('states the single item, the calculated line amount, separate supplier delivery and the draft limitation', () => {
    const template = localize(base)
    expect(template.description).toContain('פריט או שירות אחד')
    expect(template.description).toContain('״סכום לפי כמות ומחיר״ הוא <a href="/features/calculated-fields">שדה מחושב</a>')
    expect(template.description).toContain('שינוי הכמות לא משנה אותו')
    expect(template.structure.description).toContain('אינו שולח לספק')
    expect(template.structure.description).toContain('שמירת התקדמות בדפדפן כבויה')
    expect(template.structure.properties[0].content).not.toContain('<h1')
    expect(template.description).not.toContain('<h1')
  })

  it.each([
    ['original', base],
    ['absent', { ...base, structure: undefined }],
    ['reordered', { ...base, structure: { properties: [...base.structure.properties].reverse() } }],
  ])('resolves %s fields and effective metadata through the actual detail query and first save', async (_label, source) => {
    const resolved = await resolve(source)
    expectDefaults(resolved)
    expectMetadata(resolved)
    const draft = buildCreateFormData({ structure: resolved.structure, sourceTemplate: slug })
    expect(draft.properties).toEqual(resolved.structure.properties)
    expect(draft.auto_save).toBe(false)
    expect(draft.template_source).toEqual({ contract: 'template-origin-v1', slug })
    expect(base.structure.properties).toHaveLength(8)
  })

  it('normalizes the same procurement metadata in the catalog list', async () => {
    const list = (await resolve(base, true)).find(template => template.slug === slug)
    expectMetadata(list)
    const detail = await resolve(base)
    for (const key of ['slug', 'creator_id', 'types', 'related_templates', 'industries']) {
      expect(detail[key]).toEqual(list[key])
    }
  })

  it('does not alter unrelated upstream or local catalog entries', async () => {
    const unrelated = { ...base, slug: 'unrelated-upstream-template' }
    expect(await resolve(unrelated, false, template => template)).toEqual(unrelated)
    const local = getLocalTemplates().find(template => template.slug === 'equipment-maintenance-service-log-form-template')
    const before = JSON.stringify(local)
    for (const template of [unrelated, local]) {
      const resolved = (await resolve(template, true)).find(item => item.slug === template.slug)
      expect(resolved).toEqual(template)
    }
    expect(JSON.stringify(local)).toBe(before)
  })

  it('does not add an API-hidden or deleted PO to the list through field metadata', async () => {
    const unrelated = { ...base, slug: 'unrelated-upstream-template' }
    const list = await resolve(unrelated, true)
    expect(list.some(template => template.slug === slug)).toBe(false)
    expect(list.filter(template => getLocalTemplates().some(local => local.slug === template.slug)))
      .toHaveLength(getLocalTemplates().length)
  })

  it('keeps exactly one canonical purchase-order sitemap entry', () => {
    expect(buildTemplateSitemapEntries({ templateContent: ownTemplateContentHe }).filter(entry => entry.url === `/templates/${slug}`))
      .toEqual([{ url: `/templates/${slug}`, label: 'תבנית לטופס הזמנת רכש' }])
  })

  it('does not overwrite a locally authored template with the same slug', async () => {
    const authored = { ...base, creator_id: 91, from_prod: false }
    expect(localize(authored)).toBe(authored)
    const resolved = await resolve(authored)
    expect(resolved.structure).toEqual(authored.structure)
    expect(resolved.types).toEqual(authored.types)
    expect(resolved.related_templates).toEqual(authored.related_templates)
  })

  it.each([403, 404, 410])('does not use catalog metadata to bypass API status %s', async (statusCode) => {
    api.get.mockRejectedValue({ statusCode })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    clients.push(client)
    const wrapper = mount(defineComponent({
      setup: () => ({ result: useTemplates().detail(slug, { transform: localize }) }),
      template: '<div />',
    }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
    wrappers.push(wrapper)
    await vi.waitFor(() => expect(wrapper.vm.result.isError.value).toBe(true))
    expect(wrapper.vm.result.data.value).toBeUndefined()
  })
})
