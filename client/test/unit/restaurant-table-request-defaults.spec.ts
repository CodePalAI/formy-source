import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'restaurant-table-request-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('restaurant table request template defaults', () => {
  it('says the requested time is unconfirmed in every place a guest looks', () => {
    // Page heading, the block above the fields, a dedicated field, the block
    // before submitting and the success screen all carry the same statement.
    expect(fallback.h1).toContain('אינה מאושרת עד שהצוות חוזר אליכם')
    expect(fallback.short_description).toContain('אינה מאשרת את השעה')
    expect(byId['rt-intro'].content).toMatch(/אינה הזמנת שולחן והשעה המבוקשת אינה מאושרת/)
    expect(byId['rt-confirmation-ack'].name).toMatch(/הבנתי שהשעה המבוקשת אינה מאושרת/)
    expect(byId['rt-confirmation-note'].content).toMatch(/עד לשיחה הזו אין שולחן שמור/)
    expect(fallback.structure.submitted_text).toMatch(/<strong>השעה המבוקשת אינה מאושרת\.<\/strong>/)
  })

  it('never checks, holds or books inventory', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/לא נבדקה תפוסה/)
    expect(submitted).toMatch(/לא נשמר שולחן/)
    expect(submitted).toMatch(/לא נקבעה הזמנה/)
    expect(byId['rt-requested-date'].help).toMatch(/אינה בודקת תפוסה ואינה שומרת אותו/)
    expect(byId['rt-requested-time'].help).toMatch(/אינה נבדקת מול תפוסה ואינה מאושרת בשליחה/)
    // A duplicate submission is explicitly not a second hold.
    expect(submitted).toMatch(/שליחה נוספת אינה תופסת שולחן נוסף ואינה מקדמת אתכם בתור/)
    expect(byId['rt-confirmation-note'].content).toMatch(/שליחה חוזרת אינה תופסת שולחן נוסף/)
    expect(body).toMatch(/אין בטופס יומן תפוסה חי/)
  })

  it('promises no response time, no message automation and no charge', () => {
    expect(byId['rt-preferred-contact'].help).toMatch(/אינו שולח מסרון אוטומטי ואינו מתחייב לזמן תגובה/)
    expect(byId['rt-callback-window']).toMatchObject({ type: 'select', required: false })
    expect(byId['rt-callback-window'].help).toMatch(/אינו מתחייב לחלון הזה ואינו מתחייב לזמן תגובה/)
    expect(byId['rt-confirmation-note'].content).toMatch(/אין בטופס חיוב, אין דמי ביטול ואין קנס אי הגעה/)
    expect(fallback.structure.submitted_text).toMatch(/לא בוצע תשלום/)
    expect(properties.filter(field => /price|payment|deposit|card|charge|cancel/i.test(field.id))).toHaveLength(0)
  })

  it('makes flexibility required because it is what rescues a full slot', () => {
    expect(byId['rt-flexibility']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rt-flexibility')).toEqual([
      'רק בשעה שביקשתי',
      'גמיש/ה עד חצי שעה לפני או אחרי',
      'גמיש/ה בכל שעה באותו ערב',
      'גמיש/ה גם בתאריך אחר',
      'מעדיף/ה שתציעו לי מה שפנוי',
    ])
    // Refusing to move is a valid answer, not a missing one.
    expect(optionNames('rt-flexibility')[0]).toBe('רק בשעה שביקשתי')
    expect(byId['rt-alternative-time']).toMatchObject({ type: 'text', required: false })
    expect(body).toMatch(/וגם היא תשובה תקפה לגמרי/)
  })

  it('gives staff enough to make the real decision', () => {
    expect(byId['rt-guest-name']).toMatchObject({ type: 'text', required: true })
    expect(byId['rt-contact-phone']).toMatchObject({ type: 'phone_number', required: true })
    expect(byId['rt-party-size']).toMatchObject({ type: 'number', required: true })
    expect(byId['rt-requested-date'].type).toBe('date')
    expect(byId['rt-service']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rt-service')).toContain('ערב')
    expect(byId['rt-party-size'].help).toMatch(/הוא משנה את סוג השולחן/)
  })

  it('never requires an occasion or any health detail', () => {
    expect(byId['rt-occasion']).toMatchObject({ type: 'select', required: false })
    expect(optionNames('rt-occasion')[0]).toBe('מעדיף/ה לא לציין')
    expect(byId['rt-occasion'].help).toMatch(/רשות לחלוטין/)
    expect(byId['rt-children-count']).toMatchObject({ type: 'number', required: false })
    expect(byId['rt-children-count'].help).toMatch(/אינו נדרש כדי לשלוח את הבקשה/)
    // Practical needs ask what is needed, never why.
    expect(byId['rt-accessibility']).toMatchObject({ type: 'multi_select', required: false })
    expect(optionNames('rt-accessibility')).toContain('גישה לכיסא גלגלים')
    expect(optionNames('rt-accessibility')).toContain('לא נדרש דבר מיוחד')
    expect(byId['rt-accessibility'].help).toMatch(/אין צורך להסביר למה, ואין לרשום כאן מידע רפואי/)
    expect(body).toMatch(/מבקש מה נדרש ולא למה/)
  })

  it('keeps a dietary note optional and refuses to guarantee it', () => {
    expect(byId['rt-dietary-note']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['rt-dietary-note'].help).toMatch(/בלי אבחנות רפואיות ובלי לפרט מצב בריאותי/)
    expect(byId['rt-dietary-note'].help).toMatch(/אינה מאושרת אוטומטית/)
    expect(byId['rt-dietary-note'].help).toMatch(/אינו מבטיח מזון נטול אלרגן/)
    expect(fallback.structure.submitted_text).toMatch(/נבדקת מול המטבח ואינה מאושרת אוטומטית/)
    expect(body).toMatch(/לאשר את הדבר ישירות מול המסעדה ולא להסתמך על שדה בטופס/)
  })

  it('treats seating as a preference and not as an allocation', () => {
    expect(byId['rt-seating-preference']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rt-seating-preference')[0]).toBe('אין העדפה')
    expect(optionNames('rt-seating-preference')).toContain('באזור החוץ, אם יש כזה ואם מזג האוויר מאפשר')
    expect(byId['rt-seating-preference'].help).toMatch(/אינו מבטיח אזור מסוים או שולחן מסוים/)
  })

  it('says on the success screen what was recorded and what was not', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/הבקשה התקבלה ונשמרה/)
    expect(submitted).toMatch(/אין בטופס התחייבות לזמן תגובה ואין שליחת מסרון אוטומטי/)
    // The copy denies each promise explicitly, so the lookbehind lets the
    // denial stand while the affirmative claim stays forbidden.
    expect(submitted).not.toMatch(/(?<!ולא |לא |אינה |ואינה )(ההזמנה אושרה|השולחן נשמר|המקום נשמר|התפוסה נבדקה)/)
    expect(properties.indexOf(byId['rt-intro'])).toBe(0)
    expect(byId['rt-intro'].required).toBeUndefined()
    expect(byId['rt-confirmation-note'].required).toBeUndefined()
    // The confirmation explanation sits immediately before the acknowledgement.
    expect(properties.indexOf(byId['rt-confirmation-note'])).toBe(properties.length - 2)
    expect(properties.indexOf(byId['rt-confirmation-ack'])).toBe(properties.length - 1)
  })

  it('makes the acknowledgement an unchecked statement of understanding', () => {
    expect(byId['rt-confirmation-ack']).toMatchObject({ type: 'checkbox', required: true })
    expect(byId['rt-confirmation-ack'].help).toMatch(/אין בסימון הזמנה/)
    expect(byId['rt-confirmation-ack'].help).toMatch(/אין בו שמירת שולחן/)
    expect(byId['rt-confirmation-ack'].help).toMatch(/התיבה אינה מסומנת מראש/)
    expect(byId['rt-confirmation-ack'].value).toBeUndefined()
  })

  it('records one request per submission because there is no repeating section', () => {
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.re_fill_button_text).toBe('בקשה למועד נוסף')
    expect(fallback.structure.submit_button_text).toBe('שליחת הבקשה')
    expect(body).toMatch(/אין בטופס מנגנון של סעיפים חוזרים/)
  })

  it('leaves a complete free, unsigned, upload-free path', () => {
    expect(properties.filter(field => field.type === 'signature')).toHaveLength(0)
    expect(properties.filter(field => field.type === 'files')).toHaveLength(0)
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'rt-guest-name', 'rt-contact-phone', 'rt-preferred-contact',
      'rt-requested-date', 'rt-service', 'rt-requested-time', 'rt-party-size',
      'rt-flexibility', 'rt-seating-preference', 'rt-confirmation-ack',
    ])
    expect(byId['rt-contact-email'].required).toBe(false)
    expect(byId['rt-notes'].help).toMatch(/אל תכתבו כאן פרטי אשראי, מספרי זהות או מידע רפואי מזוהה/)
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['nf-text', 'text', 'select', 'multi_select', 'email', 'phone_number', 'number', 'date', 'checkbox'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('rt-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      const options = (field.select ?? field.multi_select)?.options
      if (options) {
        expect(options.length).toBeGreaterThanOrEqual(3)
        for (const option of options) {
          expect(option.id).toMatch(/^rt-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(20)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['reservation_forms', 'request_forms'])
    expect(fallback.industries).toEqual(['food_and_beverage_forms'])
    expect(fallback.related_templates).toEqual([
      'appointment-request-form-template',
      'venue-rental-request-form-template',
      'session-booking-and-payment-form-template',
      'catering-order-request-form-template',
    ])
    expect(body).toMatch(/בלי מספר סועדים, ישיבה או גמישות למושב/)
    expect(body).toMatch(/מזמין את כל המתחם לאירוע שלם/)
    expect(body).toMatch(/פגישה מקצועית עם המשך טיפול ותשלום/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(20)
    expect(localized.structure.properties.map(field => field.id)).toContain('rt-flexibility')
  })

  it('keeps the public page copy usable and within the SEO budgets', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.seo_description).toMatch(/אינה מזמינה שולחן ואינה בודקת תפוסה בזמן אמת/)
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toBe('/img/templates/photo-1511882150382-421056c89033.jpg')
    expect(fallback.publicly_listed).toBe(true)
  })
})
