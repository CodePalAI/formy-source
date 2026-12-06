// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'two-party-agreement-form-template'
const PREFIX = 'two-party-agreement-'
const LAYOUT_TYPES = new Set(['nf-text', 'nf-page-break'])
// The Free plan's fields_per_form. Text blocks and page breaks are not fields.
const FREE_FIELD_LIMIT = 30
const COMPANY = 'חברה או עסק'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)

const byId = (fields, id) => fields.find(field => field.id === `${PREFIX}${id}`)
const optionNames = field => field.select.options.map(option => option.name)
const conditionValues = field => field.logic.conditions.children.map(child => [child.identifier, child.value.value])
const answers = localized => localized.questions.map(item => item.answer).join('\n')

describe('two-party agreement starter', () => {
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

    // Parties, terms, signature: three short pages.
    expect(fields.filter(field => field.type === 'nf-page-break')).toHaveLength(2)

    const inputs = fields.filter(field => !LAYOUT_TYPES.has(field.type))
    // The FAQ tells Free users how many fields there are; keep them in step.
    expect(inputs).toHaveLength(15)
    expect(inputs.length).toBeLessThanOrEqual(FREE_FIELD_LIMIT)
    for (const field of inputs) {
      expect(['text', 'select', 'phone_number', 'email', 'date', 'checkbox', 'signature']).toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
    }
    // The other party signs here; the business signs in a signing round.
    expect(inputs.filter(field => field.type === 'signature').map(field => field.id)).toEqual([`${PREFIX}signature`])
    expect(byId(fields, 'signature')).toMatchObject({ type: 'signature', required: true, name: 'חתימת צד ב\'' })

    expect(optionNames(byId(fields, 'party-type'))).toEqual(['אדם פרטי', COMPANY])
    for (const id of ['date', 'party-type', 'name', 'id-number', 'street', 'city', 'phone', 'email']) {
      expect(byId(fields, id).required).toBe(true)
    }
    expect(byId(fields, 'date').prefill_today).toBe(true)
    expect(byId(fields, 'phone').type).toBe('phone_number')
    expect(byId(fields, 'email').type).toBe('email')
    // An ID number and a company number are both nine digits.
    expect(byId(fields, 'id-number')).toMatchObject({ input_mask: '999999999', name: 'מספר ת.ז. או ח.פ.' })
    expect(byId(fields, 'id-number').help).toContain('9 ספרות')

    // Only a company or a business names the person who signs for it. The
    // conditions compare the option's name, so it must still be one.
    for (const id of ['signer-name', 'signer-role']) {
      const field = byId(fields, id)
      expect(field.hidden).toBe(true)
      expect(field.required).toBe(false)
      expect(conditionValues(field)).toEqual([[`${PREFIX}party-type`, COMPANY]])
      expect(field.logic.actions).toEqual(['show-block', 'require-answer'])
    }

    // Values that vary per counterparty are optional fields, so a prefilled
    // link can carry them and a blank one does not block sending.
    expect(byId(fields, 'consideration')).toMatchObject({ type: 'text', required: false })
    expect(byId(fields, 'start-date')).toMatchObject({ type: 'date', required: false })

    for (const id of ['ack-read', 'ack-accurate']) {
      expect(byId(fields, id)).toMatchObject({ type: 'checkbox', required: true, use_toggle_switch: false })
    }
    expect(byId(fields, 'ack-read').help).toContain('אינו החתימה')

    expect(localizeTemplateForLocale(localized, 'he').structure.properties)
      .toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
    expect(localized.structure.layout_rtl).toBe(true)
    expect(localized.structure.re_fillable).toBe(false)
    // One shared device must not restore one party's answers for the next.
    expect(localized.structure.auto_save).toBe(false)
    expect(localized.structure.enable_partial_submissions).toBe(false)
    expect(localized.structure.pdf_settings).toEqual({ enabled: true, show_on_thank_you: true })
  })

  it('leaves the terms to the business, as headings and guidance only', () => {
    const blocks = base.structure.properties.filter(field => field.type === 'nf-text')
    const text = blocks.map(block => block.content).join('\n')

    for (const heading of ['א. הצדדים', 'ב. מבוא', 'ג. מהות ההסכם', 'ד. התחייבויות הצדדים', 'ה. תמורה ותשלום',
      'ו. תקופה וסיום', 'ז. הפרה', 'ח. כללי', 'ט. אישור וחתימה']) {
      expect(text).toContain(`<h2>${heading}</h2>`)
    }
    expect(text).toContain('[להשלמה: יישוב]')
    expect(text).toContain('הואיל ו')
    expect(text).toContain('(להלן: "צד ב\'")')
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
      expect(result.name).toBe('הסכם בין שני צדדים')
      expect(result.structure.properties.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
      expect(result.types).toEqual(['legal_forms'])
      expect(result.industries).toEqual(['services_forms'])
      expect(result.related_templates).toContain('contract-addendum-form-template')
      expect(result.description).toContain('DEMO-51')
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

    // The page states no rule of law (ymyl 'no-claims'): it says what Formy records and
    // does not do, and sends the legal weight of the signature to a lawyer.
    for (const text of [localized.description, faq]) {
      expect(text).not.toMatch(/nevo\.co\.il|wikisource|חוק |סעיף \d|מאובטחת|מאושרת|קביל|נטל|גורם מעצב/)
    }
    expect(localized.description).toContain('אינה גורם מאשר ואינה מנפיקה תעודה לחתימה')
    expect(localized.description).toContain('זו שאלה לעורך דין')

    // Specific agreements go to their own templates, and an amendment to the addendum.
    for (const target of ['freelance-service-agreement-form-template', 'subcontractor-agreement-form-template',
      'maintenance-agreement-form-template', 'employment-agreement-form-template',
      'personal-trainer-agreement-form-template', 'non-disclosure-agreement-nda-request-template',
      'rental-agreement-form-template', 'car-sale-agreement-form-template', 'contract-addendum-form-template']) {
      expect(localized.description).toContain(`/templates/${target}"`)
    }

    // The business signs through a signing round, described with the editor's own labels.
    for (const label of ['"הגדרות"', '"שליחה ותגובות"', '"סבב חתימות"', '"הפעלת סבב חתימות"', '"הוספת שלב"',
      '"מה נדרש מהם"', '"מי הנמען"', '"כתובת קבועה"', '"שמירת הסבב"', '"בסיום הסבב"',
      '"מילוי מראש ב-URL"', '"יצירת URL עם מילוי מראש"', '"מושבת"', '"אישור השלמת חתימה אלקטרונית"']) {
      expect(localized.description).toContain(label)
    }

    // The Free plan's numbers, as plans.php sets them.
    expect(faq).toContain('יש בה 15 שדות')
    expect(faq).toContain('עד 30 בטופס')
    expect(faq).toContain('עד 3 שלבים')
    expect(faq).toContain('5 מסמכים חתומים לכל חודש קלנדרי')
  })

  it('shows its own text over the copy the API row was seeded with', () => {
    // The deploy seeds the row once and never rewrites it, and the page takes
    // the row's description unless the Hebrew overlay has one.
    const seeded = {
      ...base,
      description: '<h2 id="two-party-agreement-who">הסכם</h2><p>נוסח ישן</p>',
      questions: [{ question: 'שאלה ישנה', answer: 'תשובה ישנה' }],
    }
    const localized = localizeTemplateForLocale(seeded, 'he')
    const own = localizeTemplateForLocale(base, 'he')

    expect(localized.description).toBe(own.description)
    expect(localized.description).not.toContain('נוסח ישן')
    expect(localized.questions).toEqual(own.questions)
  })

  it('does not rewrite a saved agreement or its authored terms', () => {
    const saved = {
      ...base, creator_id: 9123,
      structure: { ...base.structure, properties: [{ id: 'owner-term', type: 'nf-text', content: '<p>תנאי שמורים</p>' }] },
    }
    expect(localizeTemplateForLocale(saved, 'he').structure).toEqual(saved.structure)
  })
})
