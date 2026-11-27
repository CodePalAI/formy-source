// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'cosmetic-treatment-health-declaration-form-template'
const PREFIX = 'cosmetic-hd-'
const LAYOUT_TYPES = new Set(['nf-text', 'nf-page-break'])
// The Free plan's fields_per_form. Text blocks and page breaks are not fields.
const FREE_FIELD_LIMIT = 30
const MINOR = 'כן'
const YES = 'כן'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)

const byId = (fields, id) => fields.find(field => field.id === `${PREFIX}${id}`)
const optionNames = field => field.select.options.map(option => option.name)
const conditionValues = field => field.logic.conditions.children.map(child => [child.identifier, child.value.value])

describe('cosmetic treatment health declaration starter', () => {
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

    // Three short pages: details, explanation and questions, declarations.
    expect(fields.filter(field => field.type === 'nf-page-break')).toHaveLength(2)

    const inputs = fields.filter(field => !LAYOUT_TYPES.has(field.type))
    expect(inputs.length).toBeLessThanOrEqual(FREE_FIELD_LIMIT)
    expect(inputs).toHaveLength(21)
    for (const field of inputs) {
      expect(['text', 'select', 'phone_number', 'email', 'date', 'checkbox', 'signature']).toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
    }
    // No respondent uploads, which Free does not allow.
    expect(fields.some(field => field.type === 'files')).toBe(false)

    // Only answers open the hidden fields, and only through show-block.
    for (const field of fields.filter(field => field.hidden)) {
      expect(field.logic.actions[0]).toBe('show-block')
      expect(field.logic.conditions.operatorIdentifier).toBe('and')
      if (!LAYOUT_TYPES.has(field.type)) expect(field.required).toBe(false)
    }

    // The client's details; the ID number is optional, masked and unverified.
    for (const id of ['full-name', 'birth-date', 'phone', 'minor']) {
      expect(byId(fields, id).required).toBe(true)
    }
    expect(byId(fields, 'birth-date').type).toBe('date')
    expect(byId(fields, 'phone').type).toBe('phone_number')
    expect(byId(fields, 'email')).toMatchObject({ type: 'email', required: false })
    expect(byId(fields, 'id-number')).toMatchObject({ type: 'text', required: false, input_mask: '999999999', slot_char: '_' })
    expect(byId(fields, 'id-number').help).toContain('הטופס אינו בודק את המספר')

    // Under 18, a parent or guardian gives details, a declaration and a signature.
    const minor = byId(fields, 'minor')
    expect(minor.name).toBe('האם מקבל/ת הטיפול מתחת לגיל 18?')
    expect(optionNames(minor)).toEqual(['לא', MINOR])
    expect(byId(fields, 'guardian-heading').logic.actions).toEqual(['show-block'])
    for (const id of ['guardian-name', 'guardian-relation', 'guardian-phone', 'guardian-consent', 'guardian-signature']) {
      const field = byId(fields, id)
      expect(field.hidden).toBe(true)
      expect(conditionValues(field)).toEqual([[`${PREFIX}minor`, MINOR]])
      expect(field.logic.actions).toEqual(['show-block', 'require-answer'])
    }
    expect(byId(fields, 'guardian-phone').type).toBe('phone_number')
    expect(optionNames(byId(fields, 'guardian-relation'))).toEqual(['הורה', 'אפוטרופוס/ית'])

    // Two signatures: the client's, required unless under 18, and the guardian's.
    const signatures = fields.filter(field => field.type === 'signature')
    expect(signatures.map(field => field.id.slice(PREFIX.length))).toEqual(['client-signature', 'guardian-signature'])
    const clientSignature = byId(fields, 'client-signature')
    expect(clientSignature).toMatchObject({ required: true, name: 'חתימת מקבל/ת הטיפול' })
    expect(clientSignature.hidden).toBeUndefined()
    expect(conditionValues(clientSignature)).toEqual([[`${PREFIX}minor`, MINOR]])
    expect(clientSignature.logic.actions).toEqual(['make-it-optional'])
    expect(byId(fields, 'guardian-signature').name).toBe('חתימת ההורה או האפוטרופוס')

    // Neutral questions, each with a details field that opens on yes.
    for (const id of ['health-condition', 'previous-treatment']) {
      expect(byId(fields, id).required).toBe(true)
      expect(optionNames(byId(fields, id))).toEqual([YES, 'לא'])
    }
    expect(conditionValues(byId(fields, 'health-condition-details'))).toEqual([[`${PREFIX}health-condition`, YES]])
    expect(conditionValues(byId(fields, 'previous-reaction'))).toEqual([[`${PREFIX}previous-treatment`, YES]])
    expect(conditionValues(byId(fields, 'previous-reaction-details'))).toEqual([
      [`${PREFIX}previous-treatment`, YES],
      [`${PREFIX}previous-reaction`, YES],
    ])

    // The client reads, answers and consents; the ticks are not the signature.
    for (const id of ['ack-explanation', 'ack-truthful', 'consent']) {
      expect(byId(fields, id)).toMatchObject({ type: 'checkbox', required: true, use_toggle_switch: false })
      expect(byId(fields, id).help).toContain('לא חתימה')
    }
    expect(byId(fields, 'guardian-consent')).toMatchObject({ type: 'checkbox', use_toggle_switch: false })
    expect(byId(fields, 'declaration-date')).toMatchObject({ type: 'date', required: true, prefill_today: true })

    expect(localizeTemplateForLocale(localized, 'he').structure.properties)
      .toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
    expect(localized.structure.layout_rtl).toBe(true)
    expect(localized.structure.re_fillable).toBe(false)
    // A shared clinic tablet must not restore one client's answers for the next.
    expect(localized.structure.auto_save).toBe(false)
    expect(localized.structure.enable_partial_submissions).toBe(false)
    expect(localized.structure.pdf_settings).toEqual({ enabled: true, show_on_thank_you: true })
  })

  it('leaves the explanation and the health questions to the clinic', () => {
    const fields = base.structure.properties
    const blocks = fields.filter(field => field.type === 'nf-text')
    const text = blocks.map(block => block.content).join('\n')

    for (const heading of ['על המידע שתמסרו', 'א. פרטי מקבל/ת הטיפול', 'ב. הורה או אפוטרופוס', 'ג. ההסבר על הטיפול',
      'ד. שאלות לפני הטיפול', 'ה. הצהרה והסכמה']) {
      expect(text).toContain(`<h2>${heading}</h2>`)
    }
    // The privacy notice has a placeholder for every item section 11 lists, and the retention period.
    const notice = byId(fields, 'privacy-notice').content
    for (const placeholder of ['[שם הקליניקה]', '[טלפון ומייל לפניות בנושא המידע]', '[הוסיפו כאן כל מטרה אחרת',
      '[כתבו אם יש חובה חוקית למסור את המידע', '[מי בקליניקה רואה את ההצהרה', '[תקופת השמירה שקבעתם', '[פרטי הקשר]']) {
      expect(notice).toContain(placeholder)
    }
    expect(notice).toContain('"מידע בעל רגישות מיוחדת"')
    expect(notice).toContain('לעיין במידע שמסרתם ולבקש לתקן אותו')

    // No treatment content: one placeholder the clinic's professional fills in.
    expect(byId(fields, 'treatment-explanation').content).toContain('[להשלמה בידי הקליניקה: שם הטיפול')
    expect(byId(fields, 'treatment-explanation').content).toContain('התבנית אינה מספקת את הנוסח הזה')
    const note = byId(fields, 'health-clinic-note').content
    expect(note).toContain('קובע הגורם המקצועי האחראי בקליניקה')
    for (const label of ['"שכפול"', '"לוגיקה מתקדמת"']) expect(note).toContain(label)

    // No contraindication list and no waiver of claims, anywhere in the form.
    const all = JSON.stringify(fields)
    expect(all).not.toMatch(/הריון|רואקוטן|אקוטן|אפילפסיה|קעקוע|שיזוף|רגישות לאור/)
    expect(all).not.toMatch(/(?:^|[\s"])פוטר(?:ת|ים)?\s|מוותר|ויתור|לא תהיה לי כל טענה|אחריות הקליניקה/)
    expect(JSON.stringify(base.description)).not.toMatch(/הריון|רואקוטן|אקוטן|אפילפסיה|קעקוע|שיזוף/)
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
      expect(result.name).toBe('הסכמה לטיפול קוסמטי והצהרת בריאות')
      expect(result.structure.properties.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
      expect(result.types).toEqual(['consent_forms', 'medical_forms'])
      expect(result.industries).toEqual(['salon_forms', 'healthcare_forms'])
      expect(result.related_templates).toContain('gym-health-declaration-form-template')
      expect(result.description).toContain('DEMO-52')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('says what the page does not promise, in the product\'s own words', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const { description } = localized
    const faq = localized.questions.map(item => `${item.question} ${item.answer}`).join('\n')

    expect(localized.questions.length).toBeGreaterThanOrEqual(6)
    expect(localized.questions.length).toBeLessThanOrEqual(9)
    expect(localized.questions[0]).toMatchObject({ question: 'האם זה טופס של משרד הבריאות?' })
    expect(localized.questions[0].answer.startsWith('לא.')).toBe(true)
    expect(description).toContain('אינה ייעוץ רפואי או משפטי')
    expect(description).toContain('Formy אינה מאמתת את זהות החותם')
    expect(description).toContain('התבנית אינה קובעת שהחוק חל, וגם לא שאינו חל')
    expect(`${description}\n${faq}`).not.toMatch(/ערובה|מובטח|חותמת זמן|חתימה דיגיטלית מאושרת|רשמי/)
    expect(localized.seo_description.length).toBeLessThanOrEqual(155)
    expect(localized.seo_description.length).toBeGreaterThanOrEqual(120)

    // The signature is ordinary; what is stored is said as the code stores it.
    expect(description).toContain('חתימה אלקטרונית רגילה')
    expect(description).toContain('מועד השליחה לפי שעון השרת, כתובת ה-IP והדפדפן')
    // Signed responses are never deleted automatically, and every declaration here is signed.
    expect(description).toContain('תגובות חתומות נשמרות תמיד ואינן נמחקות אוטומטית')
    expect(faq).toContain('לא את ההצהרות החתומות')
    // Plan gates are named: one recipient on Free, the respondent's emailed copy from Lite, team invites from Basic.
    expect(description).toContain('במסלול Free נכללים 5 מסמכים חתומים בחודש')
    expect(description).toContain('ממסלול לייט אפשר לשלוח התראות לכמה כתובות')
    expect(description).toContain('הזמנת אנשים נוספים לסביבת העבודה זמינה ממסלול בסיסי')
    expect(description).toContain('בשרתי AWS בארצות הברית')
    for (const label of ['"שימוש בתבנית"', '"שכפול"', '"לוגיקה מתקדמת"', '"ניקוי"', '"פרסום"', '"העתקת קישור"', '"שליחה ותגובות"',
      '"שמירת תגובות"', '"מחיקה אוטומטית של תגובות ישנות"', '"אימות אימייל החותם (קוד חד-פעמי)"', '"כלול נתוני טופס"',
      '"שליחת עותק מהטופס"', '"שאלון מוגן"', '"כפתור הורדה בעמוד התודה"']) {
      expect(description).toContain(label)
    }
    // The page counts the fields it ships.
    const inputs = base.structure.properties.filter(field => !LAYOUT_TYPES.has(field.type))
    expect(description).toContain(`בטופס ${inputs.length} שדות, בתוך מגבלת 30 השדות`)

    // Law: only the sections read, and the patient's-rights question is left to the advisor.
    expect(description).toContain('https://www.nevo.co.il/law_html/law00/71631.htm')
    expect(description).toContain('https://www.nevo.co.il/law_html/law00/71833.htm')
    expect(description).toContain('https://www.nevo.co.il/law_html/law00/72042.htm')
    expect(description).toContain('(סעיף 3)')
    expect(description).toContain('(סעיף 14)')
    expect(description).toContain('סעיף 18(א)')
    expect(description).not.toContain('gov.il')

    for (const related of ['gym-health-declaration-form-template', 'health-declaration-form-template',
      'medical-history-questionnaire-template', 'patient-registration-form-template',
      'photo-video-publication-consent-form-template', 'appointment-request-form-template']) {
      expect(description).toContain(`/templates/${related}`)
    }
    expect(description).toContain('/features/appointment-booking')
  })

  it('does not rewrite a saved declaration or its authored text', () => {
    const saved = {
      ...base, creator_id: 9123,
      structure: { ...base.structure, properties: [{ id: 'owner-text', type: 'nf-text', content: '<p>הסבר שמור</p>' }] },
    }
    expect(localizeTemplateForLocale(saved, 'he').structure).toEqual(saved.structure)
  })
})
