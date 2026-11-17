// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'subcontractor-agreement-form-template'
const PREFIX = 'subcontractor-agreement-'
const LAYOUT_TYPES = new Set(['nf-text', 'nf-page-break'])
// The Free plan's fields_per_form. Text blocks and page breaks are not fields.
const FREE_FIELD_LIMIT = 30
const WITH_WORKERS = 'הקבלן ועובדים שהוא מעסיק'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)

const byId = (fields, id) => fields.find(field => field.id === `${PREFIX}${id}`)
const optionNames = field => field.select.options.map(option => option.name)
const conditionValues = field => field.logic.conditions.children.map(child => [child.identifier, child.value.value])

describe('subcontractor agreement starter', () => {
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

    // Five short pages, so a subcontractor can sign it on a phone.
    expect(fields.filter(field => field.type === 'nf-page-break')).toHaveLength(4)

    const inputs = fields.filter(field => !LAYOUT_TYPES.has(field.type))
    expect(inputs.length).toBeLessThanOrEqual(FREE_FIELD_LIMIT)
    for (const field of inputs) {
      expect(['text', 'select', 'phone_number', 'email', 'date', 'number', 'files', 'checkbox', 'signature']).toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
    }

    // Respondents cannot upload on the Free plan: no document may block sending.
    const uploads = fields.filter(field => field.type === 'files')
    expect(uploads.map(field => field.id.slice(PREFIX.length)))
      .toEqual(['license-file', 'insurance-file', 'business-file', 'books-file', 'withholding-file'])
    expect(uploads.every(field => field.required === false)).toBe(true)

    // Only answers open the hidden fields, and only through show-block.
    for (const field of fields.filter(field => field.hidden)) {
      expect(field.logic.actions[0]).toBe('show-block')
    }

    // The subcontractor fills in their own details and the business status
    // decides who signs for them.
    expect(optionNames(byId(fields, 'status'))).toEqual(['עוסק מורשה', 'עוסק פטור', 'חברה', 'שותפות'])
    for (const id of ['status', 'name', 'id-number', 'address', 'phone', 'email', 'start-date', 'rate-model', 'rate']) {
      expect(byId(fields, id).required).toBe(true)
    }
    expect(byId(fields, 'phone').type).toBe('phone_number')
    expect(byId(fields, 'email').type).toBe('email')
    expect(conditionValues(byId(fields, 'signer-role'))).toEqual([
      [`${PREFIX}status`, 'חברה'],
      [`${PREFIX}status`, 'שותפות'],
    ])
    expect(byId(fields, 'signer-role').logic.actions).toEqual(['show-block', 'require-answer'])

    // A subcontractor who works alone never sees the workers' fields. The
    // conditions compare the option's name, so it must still be one.
    const workers = byId(fields, 'workers')
    expect(optionNames(workers)).toContain(WITH_WORKERS)
    for (const id of ['workers-count', 'license-number', 'license-file', 'ack-workers']) {
      const field = byId(fields, id)
      expect(field.hidden).toBe(true)
      expect(field.required).toBe(false)
      expect(conditionValues(field)).toEqual([[`${PREFIX}workers`, WITH_WORKERS]])
    }
    expect(byId(fields, 'ack-workers').logic.actions).toEqual(['show-block', 'require-answer'])
    expect(byId(fields, 'license-number').logic.actions).toEqual(['show-block'])
    expect(byId(fields, 'workers-count').min_value).toBe(1)

    // The licence applies to cleaning, guarding and security through workers,
    // and the help says so rather than asking every subcontractor for one.
    expect(byId(fields, 'license-number').help).toContain('ניקיון, שמירה או אבטחה באמצעות עובדים')

    // The subcontractor reads, commits and signs; the ticks are not the signature.
    for (const id of ['ack-terms', 'ack-customers', 'ack-accurate']) {
      expect(byId(fields, id)).toMatchObject({ type: 'checkbox', required: true, use_toggle_switch: false })
    }
    expect(byId(fields, 'ack-terms').help).toContain('לא חתימה')
    expect(byId(fields, 'signature')).toMatchObject({ type: 'signature', required: true, name: 'חתימת הקבלן' })
    expect(byId(fields, 'signer-name').required).toBe(true)
    expect(byId(fields, 'signature-date').prefill_today).toBe(true)

    expect(localizeTemplateForLocale(localized, 'he').structure.properties)
      .toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
    expect(localized.structure.layout_rtl).toBe(true)
    expect(localized.structure.re_fillable).toBe(false)
    // One shared device must not restore one subcontractor's answers for the next.
    expect(localized.structure.auto_save).toBe(false)
    expect(localized.structure.enable_partial_submissions).toBe(false)
    expect(localized.structure.pdf_settings).toEqual({ enabled: true, show_on_thank_you: true })
  })

  it('leaves every term the business sets in its own text blocks', () => {
    const blocks = base.structure.properties.filter(field => field.type === 'nf-text')
    const text = blocks.map(block => block.content).join('\n')

    for (const heading of ['א. הצדדים', 'ב. השירותים ושיבוץ העבודות', 'ג. עובדי הקבלן', 'ד. העבודה אצל לקוחות העסק',
      'ה. לקוחות העסק וסודיות', 'ו. תמורה ותשלום', 'ז. ביטוח ואחריות', 'ח. תקופת ההסכם וסיומו', 'ט. קבלן עצמאי',
      'י. מסמכים', 'יא. הצהרות וחתימה']) {
      expect(text).toContain(`<h2>${heading}</h2>`)
    }
    expect(text).toContain('[להשלמה: שם העסק')
    expect(text).toContain('שוטף + 30')
    expect(text).toContain('אסור לשכפל אותם')
    expect(text).toContain('אינם גובים תשלום או מקדמה מלקוחות העסק')
    // Neither clause the law may limit is presented as certain.
    expect(text).toContain('התבנית אינה מבטיחה שאפשר לאכוף סעיף כזה')
    expect(text).toContain('התבנית אינה קובעת אם מתקיימים בפועל יחסי עובד ומעביד')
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
      expect(result.name).toBe('הסכם קבלן משנה')
      expect(result.structure.properties.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
      expect(result.types).toEqual(['legal_forms'])
      expect(result.industries).toEqual(['services_forms', 'construction_forms'])
      expect(result.related_templates).toContain('freelance-service-agreement-form-template')
      expect(result.description).toContain('DEMO-41')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('says what the page does not promise and where the law comes from', () => {
    const localized = localizeTemplateForLocale(base, 'he')

    expect(localized.description).toContain('ולא ייעוץ משפטי')
    expect(localized.description).toContain('אינה מפיקה חשבוניות')
    expect(localized.description).toContain('אינה מאמתת רישיון או ביטוח')
    expect(localized.description).not.toMatch(/ערובה|מובטח/)
    expect(localized.seo_description).toContain('אינה ייעוץ משפטי')
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)

    // The licence rule rests on the law as published in Sefer HaChukim, the
    // only sources its ymyl record read. www.gov.il refused scripted reads, so
    // the page relays no Ministry of Labor page (ymyl-sources.js).
    expect(localized.description).toContain('https://www.nevo.co.il/law_html/law01/116_001.htm')
    for (const publication of ['18/law/18_lsr_301061.pdf', '18/law/18_lsr_300961.pdf', '20/law/20_lsr_366894.pdf']) {
      expect(localized.description).toContain(`https://fs.knesset.gov.il/${publication}`)
    }
    expect(localized.description).toContain('סעיף 10א לחוק מחיל על קבלן שירות את הוראות הרישוי שבחוק')
    for (const text of [localized.description, ...localized.questions.map(item => item.answer)]) {
      expect(text).not.toMatch(/www\.gov\.il|משרד העבודה/)
    }

    // The direction is the reverse of the freelance agreement, and the page says so.
    expect(localized.description).toContain('/templates/freelance-service-agreement-form-template')
    expect(localized.description).toContain('/templates/employment-agreement-form-template')
    // The business signs through a signing round, described with the editor's own labels.
    for (const label of ['"הגדרות"', '"שליחה ותגובות"', '"סבב חתימות"', '"הוספת שלב"', '"כתובת קבועה"', '"שמירת הסבב"']) {
      expect(localized.description).toContain(label)
    }
  })

  it('shows its own text over the copy the API row was seeded with', () => {
    // The deploy seeds the row once and never rewrites it, and the page takes
    // the row's description unless the Hebrew overlay has one.
    const seeded = {
      ...base,
      description: '<h2 id="subcontractor-agreement-license">רישיון</h2><p>לפי משרד העבודה</p>',
      questions: [{ question: 'שאלה ישנה', answer: 'תשובה ישנה' }],
    }
    const localized = localizeTemplateForLocale(seeded, 'he')
    const own = localizeTemplateForLocale(base, 'he')

    expect(localized.description).toBe(own.description)
    expect(localized.description).not.toContain('לפי משרד העבודה')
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
