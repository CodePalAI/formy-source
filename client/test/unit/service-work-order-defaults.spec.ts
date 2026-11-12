import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'service-work-order-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('service work order template defaults', () => {
  it('describes an approved job to be done, not a customer enquiry', () => {
    expect(byId['wo-source']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('wo-source')).toEqual([
      'הצעת מחיר שאושרה',
      'פנייה או קריאת שירות שאושרה',
      'חוזה או הסכם שירות קיים',
      'עבודה פנימית בלי מסמך לקוח קודם',
    ])
    expect(byId['wo-source-reference']).toMatchObject({ type: 'text', required: false })
    expect(byId['wo-source-reference'].help).toMatch(/אינו מושך נתונים מטופס אחר/)
    expect(byId['wo-authorization']).toMatchObject({ type: 'select', required: true })
    expect(byId['wo-authorization'].help).toMatch(/אישור מוקדם אינו אישור מסירה בסיום/)
    expect(body).toMatch(/הלקוח כבר אישר/)
  })

  it('writes the scope in both directions', () => {
    expect(byId['wo-scope']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['wo-scope'].help).toMatch(/מה שלא נכתב כאן לא אושר/)
    expect(byId['wo-exclusions']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['wo-exclusions'].help).toMatch(/עוצר עבודה שאיש לא אישר/)
    expect(body).toMatch(/שדה ההיקף אומר מה לעשות, ושדה החריגים אומר מה במפורש לא/)
  })

  it('keeps a planned date from reading as a reserved slot', () => {
    expect(byId['wo-schedule-state']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('wo-schedule-state')).toEqual([
      'טרם נקבע מועד',
      'מועד מתוכנן, טרם תואם מול הלקוח',
      'מועד תואם מול הלקוח',
    ])
    expect(optionNames('wo-schedule-state')[0]).toBe('טרם נקבע מועד')
    // The date itself is optional, so a work order with no date at all is a
    // complete record rather than a blocked one.
    expect(byId['wo-planned-date']).toMatchObject({ type: 'date', required: false, prefill_today: false })
    expect(byId['wo-planned-date'].help).toMatch(/תכנון בלבד ואינו שריון של שעה/)
    expect(byId['wo-schedule-state'].help).toMatch(/אינו משריין תור, אינו תופס יומן של טכנאי/)
    expect(byId['wo-priority'].help).toMatch(/אינה מתזמנת דבר ואינה מבטיחה זמן תגובה/)
  })

  it('never turns a saved record into an assignment or a ready job', () => {
    expect(byId['wo-assignment']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('wo-assignment')[0]).toBe('טרם שויך לאיש צוות')
    expect(byId['wo-assignment'].help).toMatch(/השמירה אינה משייכת עובד ואינה שולחת לו הודעה/)
    expect(byId['wo-assignee']).toMatchObject({ type: 'text', required: false })
    expect(byId['wo-readiness']).toMatchObject({ type: 'select', required: true })
    // Every blocking state comes before "ready", so the safe answer is never
    // the one a hurried filler lands on by default.
    expect(optionNames('wo-readiness')).toEqual([
      'ממתין לאישור גישה או להרשאת כניסה',
      'ממתין לחלקים או לחומרים',
      'ממתין להשלמת אישור הלקוח',
      'ממתין לתיאום מועד',
      'מוכן לביצוע',
    ])
    expect(byId['wo-readiness'].help).toMatch(/אינה הופכת מוכנה בגלל שנשמרה/)
  })

  it('separates planned work from work actually performed', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/בריף ביצוע מתוכנן בלבד/)
    expect(submitted).toMatch(/אינה תיעוד של עבודה שבוצעה/)
    expect(submitted).toMatch(/את הביצוע בפועל רשמו ביומן העבודה/)
    expect(submitted).not.toMatch(/העבודה בוצעה|העובד שובץ|המועד נשמר/)
    expect(byId['wo-estimated-hours']).toMatchObject({ type: 'number', required: false })
    expect(byId['wo-estimated-hours'].help).toMatch(/השעות שבוצעו בפועל נרשמות ביומן העבודה/)
    expect(body).toMatch(/ביומן העבודה, לא כאן/)
  })

  it('claims no dispatch, calendar, purchase order, invoice or acceptance', () => {
    expect(body).toMatch(/אין בו אופטימיזציית שיבוץ/)
    expect(body).toMatch(/אין יומן טכנאים/)
    expect(body).toMatch(/אין מעקב סטטוס חי/)
    expect(body).toMatch(/אינו הזמנת רכש מספק, אינו חשבונית ואינו תשלום/)
    expect(body).toMatch(/אינו אישור מסירה של הלקוח בסיום/)
    expect(fallback.structure.submitted_text).toMatch(/אינה מהווה הזמנת רכש, חשבונית או תשלום/)
    expect(byId['wo-materials'].help).toMatch(/אינה הזמנת רכש מספק ואינה מזמינה דבר/)
  })

  it('asks for access constraints without asking for secrets', () => {
    expect(byId['wo-access']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['wo-access'].help).toMatch(/אל תרשמו כאן קודי אזעקה או סיסמאות/)
    for (const field of properties) {
      expect(field.name).not.toMatch(/סיסמ|קוד אזעקה|קוד כספת/)
    }
  })

  it('leaves a complete unsigned, attachment-free path on the free plan', () => {
    expect(byId['wo-signature']).toMatchObject({ type: 'signature', required: false })
    expect(byId['wo-signature'].help).toMatch(/נספרת במכסת ההגשות החתומות של המסלול/)
    expect(byId['wo-signature'].help).toMatch(/ואינה אישור מסירה של הלקוח בסיום העבודה/)
    expect(byId['wo-attachments']).toMatchObject({ type: 'files', required: false })
    expect(byId['wo-attachments'].help).toMatch(/דורשת Lite ומעלה/)
    const required = properties.filter(field => field.required).map(field => field.id)
    expect(required).not.toContain('wo-signature')
    expect(required).not.toContain('wo-attachments')
    expect(required).not.toContain('wo-planned-date')
    expect(required).not.toContain('wo-assignee')
    expect(required).toEqual([
      'wo-reference', 'wo-source', 'wo-authorization', 'wo-customer', 'wo-site',
      'wo-scope', 'wo-priority', 'wo-schedule-state', 'wo-assignment', 'wo-readiness',
    ])
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['text', 'select', 'date', 'number', 'files', 'signature'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('wo-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      if (field.type === 'select') {
        expect(field.select.options.length).toBeGreaterThanOrEqual(3)
        for (const option of field.select.options) {
          expect(option.id).toMatch(/^wo-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(22)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.submit_button_text).toBe('שמירת הזמנת העבודה')
    // Every placeholder that names an identifier, a party or a site is
    // visibly fictional, so no published example reads as a real customer,
    // quote or address.
    for (const id of ['wo-reference', 'wo-source-reference', 'wo-scope', 'wo-access']) {
      expect(byId[id].placeholder).toMatch(/דוגמה|DEMO/)
    }
    // The exclusions sample names no party at all — it is a list of work that
    // is out of scope — so it carries no identifier to make fictional.
    expect(byId['wo-exclusions'].placeholder).not.toMatch(/\d|@|בע"מ|בע״מ/)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['order_forms', 'field_report_forms'])
    expect(fallback.industries).toEqual(['services_forms', 'construction_forms'])
    expect(fallback.related_templates).toEqual([
      'client-inquiry-service-request-form-template',
      'price-quote-form-template',
      'work-log-form-template',
    ])
    expect(body).toMatch(/הוא הצד של הלקוח, לפני שהוחלט משהו/)
    expect(body).toMatch(/מדווח על תקלה בפריט מסוים/)
    expect(body).toMatch(/מתעד מה בוצע בפועל/)
    // One work order for every trade, not a page per trade.
    expect(body).toMatch(/אחרי ההסכמה ולפני הביצוע/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(22)
    expect(localized.structure.properties.map(field => field.id)).toContain('wo-readiness')
  })

  it('keeps the public page copy usable and honest', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_description.length).toBeLessThanOrEqual(320)
    expect(fallback.h1).toBe('טופס הזמנת עבודה לצוות השירות')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toMatch(/^\/img\/templates\//)
  })
})
