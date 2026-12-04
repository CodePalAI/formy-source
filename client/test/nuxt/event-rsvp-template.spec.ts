// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'event-rsvp-form-template'
const PREFIX = 'event-rsvp-'
const LAYOUT_TYPES = new Set(['nf-text', 'nf-page-break'])
// The Free plan's fields_per_form. Text blocks and page breaks are not fields.
const FREE_FIELD_LIMIT = 30
const YES = 'כן, אגיע'
const NO = 'לא אוכל להגיע'
const MAYBE = 'עוד לא בטוח/ה'
const ATTENDING = `${PREFIX}attending`

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)

const byId = (fields, id) => fields.find(field => field.id === `${PREFIX}${id}`)
const optionNames = (field, key = 'select') => field[key].options.map(option => option.name)
const conditionValues = field => field.logic.conditions.children.map(child => [child.identifier, child.value.value])
const publicCopy = page => [
  page.name, page.h1, page.seo_title, page.seo_description, page.short_description ?? '', page.description,
  ...page.questions.flatMap(item => [item.question, item.answer]),
  JSON.stringify(page.structure),
].join('\n')

describe('event RSVP starter', () => {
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

    // An RSVP has to be quick: one page, a handful of questions.
    expect(fields.filter(field => field.type === 'nf-page-break')).toHaveLength(0)
    const inputs = fields.filter(field => !LAYOUT_TYPES.has(field.type))
    expect(inputs.length).toBeLessThanOrEqual(FREE_FIELD_LIMIT)
    expect(inputs.length).toBeLessThanOrEqual(12)
    for (const field of inputs) {
      expect(['text', 'select', 'multi_select', 'phone_number', 'email', 'number']).toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
    }
    // No signature, no uploads: nothing here is counted against a plan quota.
    expect(fields.filter(field => ['signature', 'files', 'payment'].includes(field.type))).toEqual([])

    for (const id of ['name', 'phone', 'attending']) expect(byId(fields, id).required).toBe(true)
    expect(byId(fields, 'phone').type).toBe('phone_number')
    expect(byId(fields, 'email')).toMatchObject({ type: 'email', required: false })

    // The three answers the conditions compare by name.
    const attending = byId(fields, 'attending')
    expect(attending.type).toBe('select')
    expect(optionNames(attending)).toEqual([YES, NO, MAYBE])

    // Only answers open the hidden fields, and only through show-block.
    for (const field of fields.filter(field => field.hidden)) {
      expect(field.logic.actions[0]).toBe('show-block')
      if (!LAYOUT_TYPES.has(field.type)) expect(field.required).toBe(false)
    }

    // The guest count is asked only of a "yes", and then it must be answered,
    // so the summary's sum is the headcount.
    const guests = byId(fields, 'guests')
    expect(guests).toMatchObject({ type: 'number', hidden: true, min_value: 1, max_value: 4 })
    expect(guests.name).toBe('כמה אנשים יגיעו, כולל אותך?')
    expect(conditionValues(guests)).toEqual([[ATTENDING, YES]])
    expect(guests.logic.actions).toEqual(['show-block', 'require-answer'])

    // Food, access and transport can hint at health or belief: always optional.
    const diet = byId(fields, 'diet')
    expect(diet.type).toBe('multi_select')
    expect(optionNames(diet, 'multi_select')).toEqual(['צמחוני', 'טבעוני', 'ללא גלוטן', 'אחר'])
    for (const id of ['diet', 'diet-note', 'access', 'transport']) {
      const field = byId(fields, id)
      expect(field.required).toBe(false)
      expect(field.help.startsWith('לא חובה.')).toBe(true)
      expect(conditionValues(field)).toEqual([[ATTENDING, YES]])
      expect(field.logic.actions).toEqual(['show-block'])
    }

    expect(conditionValues(byId(fields, 'decline-message'))).toEqual([[ATTENDING, NO]])
    expect(conditionValues(byId(fields, 'maybe-note'))).toEqual([[ATTENDING, MAYBE]])
    expect(byId(fields, 'note').logic.conditions.operatorIdentifier).toBe('or')
    expect(conditionValues(byId(fields, 'note'))).toEqual([[ATTENDING, YES], [ATTENDING, MAYBE]])

    expect(localizeTemplateForLocale(localized, 'he').structure.properties)
      .toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
    expect(localized.structure.layout_rtl).toBe(true)
    // A second answer from the thank-you page would be counted twice.
    expect(localized.structure.re_fillable).toBe(false)
    expect(localized.structure.auto_save).toBe(false)
    expect(localized.structure.enable_partial_submissions).toBe(false)
  })

  it('leaves the event details and the privacy notice to the organiser', () => {
    const blocks = base.structure.properties.filter(field => field.type === 'nf-text')
    const text = blocks.map(block => block.content).join('\n')

    for (const placeholder of ['[שם האירוע]', '[יום ותאריך]', '[שעה]', '[שם המקום וכתובת]', '[המועד האחרון לאישור הגעה]',
      '[שם החברה או הארגון]', '[המקום או ספק הכיבוד]', '[מייל או טלפון של המארגנים]']) {
      expect(text).toContain(placeholder)
    }
    // The organiser's notice: whether to give the details, purpose, who receives them, access and correction.
    const privacy = byId(base.structure.properties, 'privacy-consent').content
    expect(privacy).toContain('מסירת הפרטים היא לבחירתך')
    expect(privacy).toContain('כדי לנהל את ההגעה לאירוע')
    expect(privacy).toContain('יימסרו רק ל')
    expect(privacy).toContain('לעיין בפרטים ולבקש לתקן אותם')
    // No hard-coded date in the form.
    expect(text).not.toMatch(/\d{1,2}[./]\d{1,2}[./]\d{2,4}/)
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
      expect(result.name).toBe('טופס אישור הגעה')
      expect(result.structure.properties.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
      expect(result.types).toEqual(['event_registration_forms'])
      expect(result.industries).toEqual(['event_forms', 'event_planning_forms'])
      expect(result.related_templates).toEqual([
        'graduation-rsvp-guest-registration-template',
        'business-event-registration-form-template',
        'event-ticket-purchase-form-template',
        'catering-order-request-form-template',
      ])
      expect(result.description).toContain('id="event-rsvp-count"')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('keeps off the queries its neighbours own', () => {
    const localized = localizeTemplateForLocale(base, 'he')

    // "אישור הגעה לאירוע" belongs to /solutions/event-registration.
    for (const title of [localized.name, localized.h1, localized.seo_title]) {
      expect(title).not.toContain('אישור הגעה לאירוע')
      expect(title).not.toMatch(/חתונה|ברית|וואטסאפ|כנס/)
      expect(title).toContain('אישור הגעה')
    }
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)

    // The solution page is linked once, for events open to the public, and the
    // narrower graduation RSVP is linked for its own occasion. The class-reunion
    // RSVP was retired on 2026-11-26 and is not linked.
    expect(localized.description.split('href="/solutions/event-registration"')).toHaveLength(2)
    expect(localized.description).not.toContain('alumni-reunion-rsvp-and-information-form-template')
    for (const neighbour of ['graduation-rsvp-guest-registration-template',
      'business-event-registration-form-template', 'event-ticket-purchase-form-template']) {
      expect(localized.description).toContain(`href="/templates/${neighbour}"`)
    }
    expect(localized.description).not.toContain('/blog/rsvp-form-guide')
  })

  it('describes the product with its own labels and promises nothing it lacks', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const page = localized.description

    for (const label of ['"שימוש בתבנית"', '"פרסום"', '"שיתוף"', '"שיתוף בוואטסאפ"', '"קוד QR"', '"העתקת התמונה"',
      '"סיכום"', '"סה״כ"', '"תגובות"', '"ייצוא"', '"עריכה"', '"ערך מרבי"',
      '"שליחה ותגובות"', '"הפעלת עריכת תגובות"', '"קישור לעריכת התגובה"',
      '"אבטחה וגישה"', '"זמינות ומכסות"', '"תאריך סגירה"', '"מצב הטופס"', '"כללי"', '"מגבלת מספר תגובות"',
      '"שליחה מרוכזת"', '"שליחה למילוי"', '"תזכורת"']) {
      expect(page).toContain(label)
    }
    // Editable submissions start on Basic, bulk send on Lite.
    expect(page).toContain('במסלול בייסיק ומעלה אפשר לתת למוזמנים לתקן')
    expect(page).toContain('במסלול לייט ומעלה אפשר לשלוח את הטופס ב"שליחה מרוכזת"')
    // The response limit counts responses, not guests, and the page says so.
    expect(page).toContain('המגבלה סופרת תשובות ולא אנשים')
    // WhatsApp opens the organiser's own app; Formy sends nothing.
    expect(page).toContain('Formy לא שולחת את ההודעה בעצמה')
    expect(page).toContain('אין בטופס הזה תזכורת אוטומטית')
    expect(page).toContain('הוא לא מוכר כרטיסים ולא גובה תשלום')
    // Not a YMYL page: the organiser completes the notice and checks it with their advisor; no statement of law.
    expect(page).toContain('ובדקו אותה עם מי שמייעץ לארגון בענייני פרטיות')
    expect(publicCopy(localized)).not.toMatch(/חוק|סעיף|wikisource|רגישות מיוחדת|מידע רגיש/)

    const copy = publicCopy(localized)
    expect(copy).not.toMatch(/ערובה|מובטח|הטוב ביותר|המדריך המלא/)
    expect(copy).not.toMatch(/[\u00AB\u00BB]/)
    expect(copy).not.toMatch(/Formy (?:שולחת|תשלח) (?:הודעות|תזכורות)/)
    expect(copy).not.toMatch(/\b20\d\d\b/)
  })

  it('shows its own text over the copy the API row was seeded with', () => {
    const seeded = {
      ...base,
      description: '<h2 id="event-rsvp-count">ספירה</h2><p>טקסט ישן</p>',
      questions: [{ question: 'שאלה ישנה', answer: 'תשובה ישנה' }],
    }
    const localized = localizeTemplateForLocale(seeded, 'he')
    const own = localizeTemplateForLocale(base, 'he')

    expect(localized.description).toBe(own.description)
    expect(localized.description).not.toContain('טקסט ישן')
    expect(localized.questions).toEqual(own.questions)
  })

  it('does not rewrite a saved RSVP form', () => {
    const saved = {
      ...base, creator_id: 9123,
      structure: { ...base.structure, properties: [{ id: 'owner-intro', type: 'nf-text', content: '<p>ערב החברה שלנו</p>' }] },
    }
    expect(localizeTemplateForLocale(saved, 'he').structure).toEqual(saved.structure)
  })
})
