// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'simple-contact-form-template'
const PREFIX = 'simple-contact-'
const LAYOUT_TYPES = new Set(['nf-text', 'nf-page-break'])
// The Free plan's fields_per_form. Text blocks are not fields.
const FREE_FIELD_LIMIT = 30
const PHONE_CALL = 'שיחת טלפון'
const WHATSAPP = 'הודעת וואטסאפ'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)

const byId = (fields, id) => fields.find(field => field.id === `${PREFIX}${id}`)
const optionNames = field => field.select.options.map(option => option.name)
const conditionValues = field => field.logic.conditions.children.map(child => [child.identifier, child.value.value])
const pageText = localized => [localized.description, ...localized.questions.map(item => item.answer)].join('\n')

describe('simple contact form starter', () => {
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

    // A short form: six questions on one page, well under the Free limit.
    expect(fields.filter(field => field.type === 'nf-page-break')).toHaveLength(0)
    const inputs = fields.filter(field => !LAYOUT_TYPES.has(field.type))
    expect(inputs.map(field => field.id.slice(PREFIX.length)))
      .toEqual(['name', 'email', 'reply-by', 'phone', 'subject', 'message'])
    expect(inputs.length).toBeLessThanOrEqual(FREE_FIELD_LIMIT)
    for (const field of inputs) {
      expect(typeof field.required).toBe('boolean')
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
    }
    // Nothing a Free respondent cannot send, and no signature to count.
    expect(fields.some(field => ['files', 'signature', 'payment'].includes(field.type))).toBe(false)

    // The starter's three answers stay, and the email stays the one sure way back.
    expect(byId(fields, 'name')).toMatchObject({ name: 'שם מלא', type: 'text', required: true })
    expect(byId(fields, 'email')).toMatchObject({ name: 'אימייל', type: 'email', required: true })
    expect(byId(fields, 'message')).toMatchObject({ name: 'הודעה', type: 'text', multi_lines: true, required: true, max_char_limit: 1000 })

    // The phone is asked for only when the person wants a call or a WhatsApp
    // message. The conditions compare the option's name, so it must still be one.
    const replyBy = byId(fields, 'reply-by')
    expect(replyBy.required).toBe(false)
    expect(optionNames(replyBy)).toEqual([PHONE_CALL, WHATSAPP, 'אימייל'])
    const phone = byId(fields, 'phone')
    expect(phone).toMatchObject({ type: 'phone_number', required: false })
    expect(phone.hidden).toBeUndefined()
    expect(phone.logic.conditions.operatorIdentifier).toBe('or')
    expect(conditionValues(phone)).toEqual([[`${PREFIX}reply-by`, PHONE_CALL], [`${PREFIX}reply-by`, WHATSAPP]])
    expect(phone.logic.actions).toEqual(['require-answer'])
    expect(byId(fields, 'subject').required).toBe(false)

    // No consent box at all, so none can be pre-ticked or bundled with the enquiry.
    expect(fields.some(field => field.type === 'checkbox')).toBe(false)

    expect(localizeTemplateForLocale(localized, 'he').structure.properties)
      .toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
    expect(localized.structure.layout_rtl).toBe(true)
    expect(localized.structure.re_fillable).toBe(false)
    expect(localized.structure.enable_partial_submissions).toBe(false)
    // A public website form: bot protection is on from the start.
    expect(localized.structure.use_captcha).toBe(true)
    expect(localized.structure.captcha_provider).toBe('recaptcha')
  })

  it('opens with the business name and ends with a short notice to fill in', () => {
    const blocks = base.structure.properties.filter(field => field.type === 'nf-text')
    expect(blocks.map(block => block.id)).toEqual([`${PREFIX}intro`, `${PREFIX}privacy-notice`])
    expect(blocks[0].content).toContain('[שם העסק]')

    // The s.11 items: purpose, whether it is a duty and what follows, the
    // controller's contact, to whom it goes, access and correction.
    const notice = blocks[1].content
    expect(notice).toContain('רק כדי לענות על הפנייה שלכם')
    expect(notice).toContain('אין חובה חוקית למסור אותם')
    expect(notice).toContain('בלי השדות המסומנים בכוכבית לא נוכל לחזור אליכם')
    expect(notice).toContain('[הפרטים לא מועברים לאחרים / הפרטים מועברים ל... לצורך ...]')
    expect(notice).toContain('לעיין במידע עליכם ולבקש לתקן אותו')
    expect(notice).toContain('[טלפון או אימייל של העסק]')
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
      expect(result.name).toBe('טופס יצירת קשר')
      expect(result.structure.properties.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
      expect(result.types).toEqual(['contact_forms'])
      expect(result.industries).toEqual(['services_forms'])
      expect(result.related_templates).toEqual([
        'client-inquiry-service-request-form-template',
        'customer-support-and-inquiry-form-template',
        'sales-lead-capture-form-template',
        'newsletter-subscription-and-updates-preferences-template',
        'personal-data-deletion-request-form-template',
      ])
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('describes the product with its own labels and plan limits', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const text = pageText(localized)

    // Sharing and embedding.
    for (const label of ['"שימוש בתבנית"', '"פרסום"', '"העתקת קישור"', '"שיתוף"', '"הטמעת הטופס באתר"', '"העתקת הקוד"', '"הטמעה כ-פופאפ"']) {
      expect(localized.description).toContain(label)
    }
    expect(localized.description).toContain('href="/features/embed-forms"')
    expect(localized.description).toContain('href="/help/embed-form-on-website"')

    // Notifications: Free sends one notification, to the owner's own address.
    for (const label of ['"תגובות"', '"אינטגרציות"', '"הוספת אינטגרציה"', '"התראת אימייל"', '"מענה אל"']) {
      expect(text).toContain(label)
    }
    expect(localized.description).toContain('במסלול החינמי ההתראה נשלחת רק לכתובת האימייל שלכם, התראה אחת לטופס')
    expect(localized.description).toContain('זמינים ממסלול לייט')
    expect(localized.description).toContain('"שליחת עותק מהטופס" בהגדרות שדה האימייל) זמין ממסלול לייט')

    // Bot protection, the thank-you text and retention, by their setting names.
    for (const label of ['"הגנה מפני בוטים"', '"הגדרות"', '"אבטחה וגישה"', '"שליחה ותגובות"', '"טקסט עמוד הצלחה"',
      '"טקסט כפתור שליחה"', '"מחיקה אוטומטית של תגובות ישנות"', '"תיבת סימון"']) {
      expect(localized.description).toContain(label)
    }
    expect(text).toContain('"הסרת ההגנה מפני בוטים"')
    expect(localized.description).toContain('href="/features/anti-spam-captcha"')
    expect(localized.description).toContain(base.structure.submitted_text.replace(/<\/?p>/g, ''))
  })

  it('makes no promise it cannot keep and points to the right neighbours', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const text = pageText(localized)

    // The privacy section cites s.11 from the law's text and gives no advice.
    expect(localized.description).toContain('href="https://he.wikisource.org/wiki/%D7%97%D7%95%D7%A7_%D7%94%D7%92%D7%A0%D7%AA_%D7%94%D7%A4%D7%A8%D7%98%D7%99%D7%95%D7%AA"')
    expect(localized.description).toContain('סעיף 11 לחוק הגנת הפרטיות')
    expect(localized.description).toContain('(סעיפים 13 ו-14)')
    expect(localized.description).toContain('התבנית אינה ייעוץ משפטי')

    // WhatsApp is a preference the business acts on, never something Formy sends.
    expect(text).toContain('את ההודעה אתם שולחים מהטלפון שלכם')
    expect(text).not.toMatch(/SMS|נשלחת? אוטומטית ב?וואטסאפ/)
    // No law is stated about marketing consent, and no figures about conversion.
    expect(text).not.toMatch(/חוק התקשורת|ספאם\s*\(|סעיף 30א|אחוז|%\s|המרה/)
    expect(text).not.toMatch(/ערובה|מובטח|הכי טוב/)

    for (const neighbour of ['client-inquiry-service-request-form-template', 'customer-support-and-inquiry-form-template',
      'sales-lead-capture-form-template', 'newsletter-subscription-and-updates-preferences-template']) {
      expect(localized.description).toContain(`href="/templates/${neighbour}"`)
    }
    expect(localized.seo_description.length).toBeGreaterThanOrEqual(120)
    expect(localized.seo_description.length).toBeLessThanOrEqual(155)
    expect(localized.questions).toHaveLength(5)
  })

  it('shows its own text over the copy the API row was seeded with', () => {
    // The deploy seeds the row once and never rewrites it, and the page takes
    // the row's description unless the Hebrew overlay has one.
    const seeded = {
      ...base,
      description: '<h2 id="simple-contact-old">ישן</h2><p>טקסט ישן</p>',
      questions: [{ question: 'שאלה ישנה', answer: 'תשובה ישנה' }],
    }
    const localized = localizeTemplateForLocale(seeded, 'he')
    const own = localizeTemplateForLocale(base, 'he')

    expect(localized.description).toBe(own.description)
    expect(localized.description).not.toContain('טקסט ישן')
    expect(localized.questions).toEqual(own.questions)
  })

  it('does not rewrite a saved contact form', () => {
    const saved = {
      ...base, creator_id: 9123,
      structure: { ...base.structure, properties: [{ id: 'owner-intro', type: 'nf-text', content: '<p>פתיח שמור</p>' }] },
    }
    expect(localizeTemplateForLocale(saved, 'he').structure).toEqual(saved.structure)
  })
})
