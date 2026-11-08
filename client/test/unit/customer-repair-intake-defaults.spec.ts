import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'customer-repair-intake-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const allHelp = properties.map(field => `${field.help ?? ''} ${field.content ?? ''}`).join(' ')

describe('customer repair intake template defaults', () => {
  it('records custody only, never an approved repair', () => {
    expect(fallback.h1).toContain('מה נמסר, באיזה מצב, ומה בדיוק אושר לבדיקה')
    expect(fallback.short_description).toContain('אינה מאשרת תיקון')
    expect(byId['rp-intro'].content).toMatch(/הוא אינו אישור תיקון ואינו הצעת מחיר/)
    expect(byId['rp-intake-ack'].name).toMatch(/רשומת קבלה בלבד ושלא אושר תיקון, מחיר או חיוב/)
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/<strong>זו רשומת קבלה בלבד\.<\/strong>/)
    expect(submitted).toMatch(/לא אושר תיקון/)
    expect(submitted).toMatch(/לא נקבע מחיר תיקון/)
    expect(submitted).toMatch(/לא בוצע חיוב/)
    expect(submitted).toMatch(/לא נקבע מועד מסירה/)
  })

  it('never asks for a password, a lock code or a data dump', () => {
    // The prohibition is stated, and no field exists that could collect one.
    expect(byId['rp-intro'].content).toMatch(/אין למסור כאן סיסמאות, קודי נעילה או צילומי מסך של קודים/)
    expect(byId['rp-item-serial'].help).toMatch(/אין למסור כאן סיסמה, קוד נעילה או קוד אבטחה/)
    expect(byId['rp-notes'].help).toMatch(/אל תכתבו כאן סיסמאות, קודי נעילה, מספרי אשראי או מספרי זהות/)
    expect(properties.filter(field =>
      /password|passcode|pin|unlock|credential|secret|backup|dump/i.test(field.id),
    )).toHaveLength(0)
    for (const field of properties) {
      expect(field.name).not.toMatch(/סיסמ|קוד נעילה|קוד אבטחה|קוד גישה/)
    }
    expect(body).toMatch(/היא נמסרת ישירות לטכנאי ובאחריות הלקוח/)
  })

  it('bounds the customer authorization to the diagnosis that was shown', () => {
    expect(byId['rp-authorization']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rp-authorization')).toEqual([
      'מאשר/ת בדיקה בהיקף שסומן, ואת עלות הבדיקה שהוצגה',
      'מאשר/ת בדיקה ללא עלות בלבד, ורוצה הצעת מחיר לפני כל בדיקה בתשלום',
      'מבקש/ת הצעת מחיר לפני כל עבודה, כולל הבדיקה עצמה',
      'אינו/ה מאשר/ת בדיקה בתשלום בשלב זה',
    ])
    // Declining paid diagnosis is a first-class choice, not an omission.
    expect(byId['rp-authorization'].help).toMatch(/סירוב לבדיקה בתשלום הוא בחירה תקפה שאינה פוגעת בשום זכות/)
    expect(byId['rp-authorization-note'].content).toMatch(/הוא אינו אישור לתיקון, אינו הסכמה למחיר תיקון ואינו חיוב/)
    expect(byId['rp-authorization-note'].content).toMatch(/אינה מייתרת החזרת הפריט ואינה יוצרת חוב/)
    // The scope it is bounded to is itself an explicit required field.
    expect(byId['rp-diagnostic-scope']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rp-diagnostic-scope')[0]).toBe('בדיקה חיצונית בלבד, בלי פתיחת המוצר')
    expect(properties.indexOf(byId['rp-authorization-note'])).toBe(properties.indexOf(byId['rp-authorization']) + 1)
  })

  it('states a diagnostic fee without ever computing, quoting or charging one', () => {
    expect(byId['rp-diagnostic-fee']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rp-diagnostic-fee')[0]).toBe('הבדיקה ללא עלות')
    expect(byId['rp-diagnostic-fee'].help).toMatch(/אינו מחשב מחיר, אינו מפיק הצעת מחיר ואינו מבצע חיוב/)
    // The amount is a free-text record of what the shop said, and it is optional
    // precisely so a free diagnosis stays a complete record.
    expect(byId['rp-fee-amount']).toMatchObject({ type: 'text', required: false })
    expect(byId['rp-fee-amount'].help).toMatch(/עלות הבדיקה בלבד ולא במחיר תיקון/)
    expect(properties.filter(field =>
      /total|invoice|vat|payment|card|charge/i.test(field.id),
    )).toHaveLength(0)
  })

  it('makes the asset and everything handed over with it identifiable', () => {
    expect(byId['rp-intake-reference']).toMatchObject({ type: 'text', required: true })
    expect(byId['rp-item-category']).toMatchObject({ type: 'select', required: true })
    expect(byId['rp-item-model']).toMatchObject({ type: 'text', required: true })
    // A serial is recorded when one exists rather than blocking intake when it
    // does not, which is what the ticket means by "when necessary".
    expect(byId['rp-item-serial']).toMatchObject({ type: 'text', required: false })
    expect(byId['rp-received-date'].type).toBe('date')
    expect(byId['rp-received-date'].help).toMatch(/אינו מועד מסירה מובטח/)
    expect(byId['rp-accessories']).toMatchObject({ type: 'multi_select', required: true })
    expect(optionNames('rp-accessories')[0]).toBe('לא נמסרו אביזרים, הפריט בלבד')
    expect(optionNames('rp-accessories')).toContain('מטען')
    expect(byId['rp-accessories'].help).toMatch(/זו הרשימה שלפיה מוחזרים הדברים בסוף/)
  })

  it('documents pre-existing damage before anything is opened', () => {
    expect(byId['rp-visible-condition']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rp-visible-condition')[0]).toBe('ללא נזק חיצוני נראה לעין')
    expect(optionNames('rp-visible-condition')).toContain('סדק או שבר בזכוכית או במסך')
    expect(byId['rp-visible-condition'].help).toMatch(/לפני כל טיפול/)
    expect(byId['rp-condition-notes']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(body).toMatch(/רשימת האביזרים היא הרשימה שלפיה הדברים מוחזרים/)
  })

  it('separates the customer report from a finding and from prior work', () => {
    expect(byId['rp-reported-fault']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['rp-reported-fault'].help).toMatch(/זהו דיווח הלקוח ולא ממצא בדיקה/)
    expect(byId['rp-reproduction-notes']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['rp-prior-work']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rp-prior-work')).toContain('בוצע ניסיון תיקון עצמי')
    expect(optionNames('rp-prior-work')).toContain('לא ידוע')
  })

  it('never promises warranty entitlement, data safety, success or manufacturer authorization', () => {
    expect(byId['rp-warranty-reference']).toMatchObject({ type: 'text', required: false })
    expect(byId['rp-warranty-reference'].help).toMatch(/ציון מספר אינו קובע זכאות/)
    expect(fallback.structure.submitted_text).toMatch(/לא נבדקה זכאות לאחריות/)
    expect(fallback.structure.submitted_text).toMatch(/אינו מבטיח שמירת מידע במכשיר, אינו מבטיח הצלחת תיקון ואינו מהווה אישור יצרן/)
    expect(byId['rp-intake-ack'].help).toMatch(/אין בו קביעת זכאות לאחריות ואין בו הבטחה לשמירת מידע במכשיר/)
    expect(body).toMatch(/האחריות לגיבוי היא של הלקוח/)
    expect(body).toMatch(/תנאי בית העסק עצמם טעונים בדיקה צרכנית ופרטיות מתאימה/)
    // Every promise word in the copy appears inside its own denial.
    expect(allHelp).not.toMatch(/(?<!ולא |לא |אינו |ואינו |אינה |ואינה )(מובטח תיקון|מובטחת שמירת מידע|אחריות מאושרת)/)
  })

  it('keeps the collection preference a preference', () => {
    expect(byId['rp-collection-preference']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rp-collection-preference')).toContain('איסוף עצמי בחנות')
    expect(byId['rp-collection-preference'].help).toMatch(/מועד המסירה נקבע אחרי הבדיקה ואינו מובטח כאן/)
    expect(byId['rp-contact-preference'].help).toMatch(/אינו שולח עדכון אוטומטי ואינו מתחייב לזמן תגובה/)
  })

  it('makes the acknowledgement an unchecked statement of understanding', () => {
    expect(byId['rp-intake-ack']).toMatchObject({ type: 'checkbox', required: true })
    expect(byId['rp-intake-ack'].help).toMatch(/הצהרת הבנה בלבד/)
    expect(byId['rp-intake-ack'].help).toMatch(/התיבה אינה מסומנת מראש/)
    expect(byId['rp-intake-ack'].value).toBeUndefined()
    expect(properties.indexOf(byId['rp-intake-ack'])).toBe(properties.length - 1)
    expect(properties.indexOf(byId['rp-intro'])).toBe(0)
    expect(byId['rp-intro'].required).toBeUndefined()
    expect(byId['rp-authorization-note'].required).toBeUndefined()
  })

  it('records one item per submission because there is no repeating section', () => {
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.re_fill_button_text).toBe('קבלת פריט נוסף')
    expect(fallback.structure.submit_button_text).toBe('שמירת טופס הקבלה')
    expect(body).toMatch(/אין בטופס מנגנון של סעיפים חוזרים/)
  })

  it('leaves a complete free, unsigned, upload-free path', () => {
    expect(properties.filter(field => field.type === 'signature')).toHaveLength(0)
    expect(properties.filter(field => field.type === 'files')).toHaveLength(0)
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'rp-intake-reference', 'rp-customer-name', 'rp-customer-phone',
      'rp-contact-preference', 'rp-item-category', 'rp-item-model',
      'rp-received-date', 'rp-accessories', 'rp-visible-condition',
      'rp-reported-fault', 'rp-prior-work', 'rp-diagnostic-scope',
      'rp-diagnostic-fee', 'rp-authorization', 'rp-collection-preference',
      'rp-intake-ack',
    ])
    expect(byId['rp-customer-email'].required).toBe(false)
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['nf-text', 'text', 'select', 'multi_select', 'email', 'phone_number', 'number', 'date', 'checkbox'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('rp-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      const options = (field.select ?? field.multi_select)?.options
      if (options) {
        expect(options.length).toBeGreaterThanOrEqual(3)
        for (const option of options) {
          expect(option.id).toMatch(/^rp-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(25)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['request_forms', 'authorization_forms'])
    expect(fallback.industries).toEqual(['retail_forms', 'services_forms'])
    expect(fallback.related_templates).toEqual([
      'product-return-and-exchange-form-template',
      'product-warranty-registration-form-template',
      'equipment-maintenance-request-form-template',
    ])
    expect(body).toMatch(/עוסק בהחזר כספי או בהחלפת פריט, ולא בקבלתו לבדיקה/)
    expect(body).toMatch(/מתעד בעלות בזמן הרכישה/)
    expect(body).toMatch(/פנייה פנימית על תקלה בציוד של הארגון/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(25)
    expect(localized.structure.properties.map(field => field.id)).toContain('rp-authorization')
  })

  it('keeps the public page copy usable and within the SEO budgets', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.seo_description).toMatch(/אינה מאשרת תיקון ואינה מחייבת בתשלום/)
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toBe('/img/templates/photo-1632935190508-baf0ac79290f.jpg')
    expect(fallback.publicly_listed).toBe(true)
  })
})
