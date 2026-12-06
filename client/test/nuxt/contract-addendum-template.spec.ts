// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'contract-addendum-form-template'
const PREFIX = 'contract-addendum-'
const LAYOUT_TYPES = new Set(['nf-text', 'nf-page-break'])
// The Free plan's fields_per_form. Text blocks and page breaks are not fields.
const FREE_FIELD_LIMIT = 30
const COMPANY = 'בשם חברה או עסק'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)

const byId = (fields, id) => fields.find(field => field.id === `${PREFIX}${id}`)
const optionNames = field => field.select.options.map(option => option.name)
const conditionValues = field => field.logic.conditions.children.map(child => [child.identifier, child.value.value])
const answers = localized => localized.questions.map(item => item.answer).join('\n')

describe('contract addendum starter', () => {
  it.each(['original', 'absent', 'reordered'])('keeps complete stable fields with %s source properties', (source) => {
    const properties = source === 'absent'
      ? undefined
      : source === 'reordered' ? [...base.structure.properties].reverse() : base.structure.properties
    const localized = localizeTemplateForLocale({
      ...base, structure: { ...base.structure, properties },
    }, 'he')
    const fields = localized.structure.properties
    const ids = fields.map(field => field.id)

    expect(ids).toEqual(base.structure.properties.map(field => field.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith(PREFIX))).toBe(true)
    expect(fields).toEqual(base.structure.properties.map(field => expect.objectContaining(field)))

    // The original agreement and the parties, the changes, the signature.
    expect(fields.filter(field => field.type === 'nf-page-break')).toHaveLength(2)

    const inputs = fields.filter(field => !LAYOUT_TYPES.has(field.type))
    expect(inputs.length).toBeLessThanOrEqual(FREE_FIELD_LIMIT)
    for (const field of inputs) {
      expect(['text', 'select', 'email', 'date', 'checkbox', 'signature']).toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
    }
    // The counterparty is not asked to upload the business's own agreement,
    // and nothing in the form needs a paid plan.
    expect(inputs.some(field => field.type === 'files')).toBe(false)
    expect(inputs.filter(field => field.type === 'signature').map(field => field.id)).toEqual([`${PREFIX}signature`])
    expect(byId(fields, 'signature')).toMatchObject({ type: 'signature', required: true })

    // The addendum names the agreement it changes.
    expect(byId(fields, 'original-name')).toMatchObject({ type: 'text', required: true })
    expect(byId(fields, 'original-date')).toMatchObject({ type: 'date', required: true })
    expect(byId(fields, 'number')).toMatchObject({ type: 'text', required: false })
    expect(byId(fields, 'effective-date')).toMatchObject({ type: 'date', required: true })
    expect(byId(fields, 'effective-date').prefill_today).toBeUndefined()

    for (const id of ['name', 'id-number', 'email', 'signing-for', 'ack', 'signature-date']) {
      expect(byId(fields, id).required).toBe(true)
    }
    expect(byId(fields, 'id-number')).toMatchObject({ input_mask: '999999999', name: 'מספר ת.ז. או ח.פ.' })
    expect(byId(fields, 'email').type).toBe('email')
    expect(byId(fields, 'signature-date').prefill_today).toBe(true)

    expect(optionNames(byId(fields, 'signing-for'))).toEqual(['בשם עצמי', COMPANY])
    for (const id of ['signer-name', 'signer-role']) {
      const field = byId(fields, id)
      expect(field.hidden).toBe(true)
      expect(field.required).toBe(false)
      expect(conditionValues(field)).toEqual([[`${PREFIX}signing-for`, COMPANY]])
      expect(field.logic.actions).toEqual(['show-block', 'require-answer'])
    }

    expect(byId(fields, 'ack')).toMatchObject({ type: 'checkbox', required: true, use_toggle_switch: false })

    expect(localizeTemplateForLocale(localized, 'he').structure.properties)
      .toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
    expect(localized.structure.layout_rtl).toBe(true)
    expect(localized.structure.re_fillable).toBe(false)
    expect(localized.structure.auto_save).toBe(false)
    expect(localized.structure.enable_partial_submissions).toBe(false)
    expect(localized.structure.pdf_settings).toEqual({ enabled: true, show_on_thank_you: true })
  })

  it('leaves the changes and the rest of the terms to the business', () => {
    const blocks = base.structure.properties.filter(field => field.type === 'nf-text')
    const text = blocks.map(block => block.content).join('\n')

    for (const heading of ['נספח להסכם', 'א. ההסכם המקורי והצדדים', 'ב. השינויים בהסכם', 'ג. שאר תנאי ההסכם',
      'ד. אישור וחתימה']) {
      expect(text).toContain(`<h2>${heading}</h2>`)
    }
    expect(text).toContain('[להשלמה: מספר הסעיף]')
    expect(text).toContain('[להשלמה: הנוסח החדש של הסעיף כולו')
    // What happens to the untouched terms is the business's own wording, to check with a lawyer.
    expect(text).toContain('את הנוסח הסופי כדאי לבדוק עם עורך דין')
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
      expect(result.name).toBe('נספח או תוספת להסכם')
      expect(result.structure.properties.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
      expect(result.types).toEqual(['legal_forms'])
      expect(result.industries).toEqual(['services_forms'])
      expect(result.related_templates).toContain('two-party-agreement-form-template')
      expect(result.related_templates).toContain('rental-extension-addendum-form-template')
      expect(result.description).toContain('DEMO-61')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('says what the page does not promise and leaves the law to a lawyer', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const faq = answers(localized)

    expect(localized.description).toContain('ולא ייעוץ משפטי')
    expect(localized.description).not.toMatch(/ערובה|מובטח/)
    expect(faq).not.toMatch(/ערובה|מובטח/)
    expect(localized.seo_description).toContain('אינה ייעוץ משפטי')
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)
    for (const text of [localized.description, faq, localized.seo_description]) {
      expect(text).not.toMatch(/[\u00AB\u00BB]/)
    }
    // The page states no rule of law (ymyl 'no-claims').
    for (const text of [localized.description, faq]) {
      expect(text).not.toMatch(/nevo\.co\.il|wikisource|חוק |סעיף \d|סעיף 3א|מאובטחת|מאושרת|קביל|נטל|גורם מעצב/)
    }
    expect(localized.description).toContain('Formy לא מנפיקה תעודה לחתימה, היא לא גורם מאשר')

    // A new agreement goes to the general template, a rental extension to its own.
    expect(localized.description).toContain('/templates/two-party-agreement-form-template"')
    expect(faq).toContain('/templates/rental-extension-addendum-form-template"')
    // Uploads are not offered on Free, and the page says so where it suggests one.
    expect(faq).toContain('במסלול Free הממלאים לא יכולים להעלות קבצים')

    for (const label of ['"הגדרות"', '"שליחה ותגובות"', '"סבב חתימות"', '"הפעלת סבב חתימות"', '"הוספת שלב"',
      '"שמירת הסבב"', '"שליחת ה-PDF החתום לכל הצדדים"', '"בסיום הסבב"', '"מילוי מראש ב-URL"', '"מושבת"',
      '"אישור השלמת חתימה אלקטרונית"']) {
      expect(localized.description).toContain(label)
    }
  })

  it('shows its own text over the copy the API row was seeded with', () => {
    const seeded = {
      ...base,
      description: '<h2 id="contract-addendum-who">נספח</h2><p>נוסח ישן</p>',
      questions: [{ question: 'שאלה ישנה', answer: 'תשובה ישנה' }],
    }
    const localized = localizeTemplateForLocale(seeded, 'he')
    const own = localizeTemplateForLocale(base, 'he')

    expect(localized.description).toBe(own.description)
    expect(localized.description).not.toContain('נוסח ישן')
    expect(localized.questions).toEqual(own.questions)
  })

  it('does not rewrite a saved addendum or its authored changes', () => {
    const saved = {
      ...base, creator_id: 9123,
      structure: { ...base.structure, properties: [{ id: 'owner-change', type: 'nf-text', content: '<p>שינוי שמור</p>' }] },
    }
    expect(localizeTemplateForLocale(saved, 'he').structure).toEqual(saved.structure)
  })
})
