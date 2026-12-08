// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'annual-activity-registration-form-template'
const PREFIX = 'annual-activity-'
const LAYOUT_TYPES = new Set(['nf-text', 'nf-page-break'])
// The Free plan's fields_per_form. Text blocks and page breaks are not fields.
const FREE_FIELD_LIMIT = 30
const MINOR = 'הורה או אפוטרופוס, עבור משתתף/ת מתחת לגיל 18'
const ADULT = 'משתתף/ת בגיר/ה (מגיל 18), עבור עצמי'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)

const byId = (fields, id) => fields.find(field => field.id === `${PREFIX}${id}`)
const optionNames = (field, key = 'select') => field[key].options.map(option => option.name)
const conditionValues = field => field.logic.conditions.children.map(child => [child.identifier, child.value.value])

describe('annual activity registration starter', () => {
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

    // Four short pages, so a parent can register on a phone.
    expect(fields.filter(field => field.type === 'nf-page-break')).toHaveLength(3)

    const inputs = fields.filter(field => !LAYOUT_TYPES.has(field.type))
    expect(inputs.length).toBeLessThanOrEqual(FREE_FIELD_LIMIT)
    for (const field of inputs) {
      expect(['text', 'select', 'multi_select', 'phone_number', 'email', 'date', 'checkbox', 'signature']).toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
    }

    // Nothing on the form is about health or asks for a document.
    expect(fields.some(field => field.type === 'files')).toBe(false)
    expect(fields.map(field => `${field.name} ${field.content || ''}`).join(' ')).not.toMatch(/אלרגי|תרופ|מחל[הות]/)

    // Who registers decides whose details and signature the form asks for.
    expect(optionNames(byId(fields, 'registrant'))).toEqual([MINOR, ADULT])
    expect(byId(fields, 'registrant').required).toBe(true)
    for (const id of ['parent-name', 'parent-relation', 'parent-phone', 'parent-email']) {
      const field = byId(fields, id)
      expect(field).toMatchObject({ hidden: true, required: false })
      expect(field.logic.conditions.operatorIdentifier).toBe('and')
      expect(conditionValues(field)).toEqual([[`${PREFIX}registrant`, MINOR]])
      expect(field.logic.actions).toEqual(['show-block', 'require-answer'])
    }
    for (const id of ['participant-phone', 'participant-email']) {
      const field = byId(fields, id)
      expect(field).toMatchObject({ hidden: true, required: false })
      expect(conditionValues(field)).toEqual([[`${PREFIX}registrant`, ADULT]])
      expect(field.logic.actions).toEqual(['show-block', 'require-answer'])
    }

    // A second parent is optional, and only a minor's registration offers it.
    expect(optionNames(byId(fields, 'second-parent'))).toEqual(['כן', 'לא'])
    expect(byId(fields, 'second-parent').logic.actions).toEqual(['show-block'])
    for (const id of ['parent2-name', 'parent2-phone', 'parent2-email']) {
      const field = byId(fields, id)
      expect(field).toMatchObject({ hidden: true, required: false })
      expect(field.logic.conditions.operatorIdentifier).toBe('and')
      expect(conditionValues(field)).toEqual([
        [`${PREFIX}registrant`, MINOR],
        [`${PREFIX}second-parent`, 'כן'],
      ])
      expect(field.logic.actions).toEqual(['show-block', 'require-answer'])
    }
    for (const field of fields.filter(field => field.hidden)) {
      expect(field.logic.actions[0]).toBe('show-block')
    }

    // The ID is optional, masked to nine digits, and says why it is asked.
    expect(byId(fields, 'id-number')).toMatchObject({ type: 'text', required: false, input_mask: '999999999', slot_char: '_' })
    expect(byId(fields, 'id-number').help).toContain('ולא שהמספר נכון')
    expect(byId(fields, 'id-number').help).toContain('מחקו את השדה')

    // The organiser edits the programmes and the payment arrangement; the form takes no payment.
    expect(byId(fields, 'programs').type).toBe('multi_select')
    expect(byId(fields, 'programs').required).toBe(true)
    expect(optionNames(byId(fields, 'programs'), 'multi_select').every(name => /^\[.+ - יום ושעה\]$/.test(name))).toBe(true)
    expect(byId(fields, 'payment-plan').required).toBe(false)
    expect(fields.some(field => field.type === 'payment')).toBe(false)

    // The parent reads the rules, ticks, and signs; the tick is not the signature.
    expect(byId(fields, 'ack-rules')).toMatchObject({
      type: 'checkbox', required: true, use_toggle_switch: false, name: 'קראתי את התקנון ואני מסכים/ה לו',
    })
    expect(byId(fields, 'ack-rules').help).toContain('לא חתימה')
    expect(fields.filter(field => field.type === 'signature')).toHaveLength(1)
    expect(byId(fields, 'rules-signature')).toMatchObject({ type: 'signature', required: true })
    expect(byId(fields, 'signer-name').required).toBe(true)
    expect(byId(fields, 'signature-date').prefill_today).toBe(true)

    expect(localizeTemplateForLocale(localized, 'he').structure.properties)
      .toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
    expect(localized.structure.layout_rtl).toBe(true)
    // A parent registers the next child from the thank-you page.
    expect(localized.structure.re_fillable).toBe(true)
    expect(localized.structure.re_fill_button_text).toBe('רישום משתתף/ת נוסף/ת')
    // One shared device must not restore one family's answers for the next.
    expect(localized.structure.auto_save).toBe(false)
    expect(localized.structure.enable_partial_submissions).toBe(false)
    expect(localized.structure.pdf_settings).toEqual({ enabled: true, show_on_thank_you: true })
  })

  it('keeps the year and every rule in the organiser\'s placeholders', () => {
    const blocks = base.structure.properties.filter(field => field.type === 'nf-text')
    const text = blocks.map(block => block.content).join('\n')

    expect(base.structure.title).not.toContain('[שנת הפעילות]')
    expect(text).toContain('לשנת הפעילות [שנת הפעילות]')
    expect(`${base.name} ${base.h1} ${base.seo_title} ${base.structure.title}`).not.toMatch(/(?<!\d)20\d\d(?!\d)|תשפ/)
    // The rules are headings with placeholders, never terms the template sets.
    expect(text).toContain('[הדביקו כאן את נוסח התקנון שלכם.')
    expect(text).toContain('[מדיניות הביטול וההחזרים של הארגון:')
    // The privacy notice names each item section 11 asks for, for the organiser to fill in.
    const privacy = byId(base.structure.properties, 'privacy').content
    for (const item of ['כדי לרשום', 'תלויה ברצונכם', 'בלי השדות המסומנים כחובה', 'הפרטים יימסרו', 'לעיון בפרטים או לבקשה לתקן אותם', '[שם איש הקשר בארגון, טלפון ומייל]']) {
      expect(privacy).toContain(item)
    }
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
      expect(result.name).toBe('טופס הרשמה לחוג ולשנת הפעילות')
      expect(result.structure.properties.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
      expect(result.types).toEqual(['registration_forms', 'enrollment_forms'])
      expect(result.industries).toEqual(['education_forms', 'sports_forms'])
      expect(result.related_templates).toContain('health-declaration-form-template')
      expect(result.description).toContain('DEMO-19')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('says what the page does not promise and states no rule of law', () => {
    const localized = localizeTemplateForLocale(base, 'he')

    expect(localized.description).toContain('ולא ייעוץ משפטי')
    expect(localized.description).toContain('הטופס אינו גובה תשלום')
    expect(localized.description).toContain('Formy אינה מאמתת את זהות החותם')
    expect(localized.description).toContain('אינה גורם מאשר חתימות ואינה מנפיקה לחותם תעודה אלקטרונית')
    expect(localized.description).not.toMatch(/ערובה|מובטח|חותמת זמן/)
    expect(localized.seo_description).toContain('לא ייעוץ משפטי')
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)

    // The YMYL record is 'no-claims': no law, section or law link anywhere on the page or in the form.
    const allText = [
      localized.description,
      ...localized.questions.flatMap(item => [item.question, item.answer]),
      JSON.stringify(localized.structure ?? base.structure ?? {}),
    ].join(' ')
    expect(allText).not.toMatch(/סעיף|חוק|nevo\.co\.il|knesset|wikisource|רגישות מיוחדת|מאובטחת|מאושרת/)
    expect(localized.description).toContain('זו שאלה ליועץ המשפטי שלכם')
    expect(localized.questions.map(item => item.answer).join(' ')).toContain('את זה מחליטים אתם, בתקנון שלכם ועם היועץ המשפטי שלכם')

    // Free's monthly signed documents, and the plans that raise them, as plans.php sets them.
    expect(localized.description).toContain('עד 5 מסמכים חתומים בחודש קלנדרי')
    expect(localized.description).toContain('מסלול לייט מעלה את המכסה ל-25')
    expect(localized.description).toContain('ומסלול בייסיק ל-150')

    // The neighbours own their jobs, and the page sends readers to them.
    for (const path of ['/templates/childcare-registration-form-template', '/templates/sports-camp-registration-form-template',
      '/templates/student-enrollment-application-form-template', '/templates/health-declaration-form-template',
      '/templates/childcare-photo-consent-form-template', '/solutions/event-registration', '/solutions/forms-for-schools']) {
      expect(localized.description).toContain(`href="${path}"`)
    }
    // The steps use the product's own labels.
    for (const label of ['"שימוש בתבנית"', '"פרסום"', '"העתקת קישור"', '"תגובות"', '"ייצוא"', '"הורדת התגובה כ-PDF"',
      '"טופס לשליחה חוזרת"', '"שכפול טופס"']) {
      expect(localized.description).toContain(label)
    }
    const answers = localized.questions.map(item => item.answer).join(' ')
    for (const label of ['"הגדרות"', '"שליחה ותגובות"', '"סבב חתימות"', '"הפעלת סבב חתימות"', '"הוספת שלב"', '"מה נדרש מהם"',
      '"לפי תשובה בטופס"', '"מי הנמען"', '"הפעלת הסבב רק בתנאים מסוימים"', '"שמירת הסבב"']) {
      expect(answers).toContain(label)
    }
    expect(localized.questions.length).toBeGreaterThanOrEqual(6)
    expect(localized.questions.length).toBeLessThanOrEqual(9)
  })

  it('does not rewrite a saved registration form or its authored rules', () => {
    const saved = {
      ...base, creator_id: 9123,
      structure: { ...base.structure, properties: [{ id: 'owner-rules', type: 'nf-text', content: '<p>התקנון שלנו</p>' }] },
    }
    expect(localizeTemplateForLocale(saved, 'he').structure).toEqual(saved.structure)
  })
})
